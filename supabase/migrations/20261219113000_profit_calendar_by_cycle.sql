-- Owner, 19 Dec 2026: the super admin profit calendar follows the business cycle (10th to the 9th) and uses exactly
-- the same figures as Company money from the first cycle (10 Dec 2026): what the company made after agent commission,
-- minus the rent saving, the full salary bill and other expenses. Earlier cycles keep the old sum
-- (money in minus every expense recorded in those dates), because they had no salary snapshot.

create or replace function private.pm_cycle(_s date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _f jsonb; _salcat uuid := (select id from public.expense_categories where name = 'Salaries');
        _new boolean := _s >= coalesce((private.cc_cfg()->>'first_cycle')::date, '2026-12-10'); _rev bigint; _costs jsonb;
begin
  if _new then
    _f := private.cc_figures(_s);
    _costs := coalesce((select jsonb_agg(jsonb_build_object('category', coalesce(c.name, 'Other'), 'kobo', x.v, 'count', x.n, 'items', x.items) order by x.v desc)
      from (select e.category_id, sum(e.amount_kobo) v, count(*) n,
                   jsonb_agg(jsonb_build_object('label', e.label, 'kobo', e.amount_kobo, 'on', e.spent_on, 'auto', e.source_key is not null) order by e.spent_on, e.amount_kobo desc) items
              from public.expenses e
             where e.status = 'approved' and e.spent_on between _s and _e and e.category_id is distinct from _salcat
               and coalesce(e.source_key, '') not like 'ia-pay-%' and coalesce(e.source_key, '') not like 'xa-payout-%'
             group by e.category_id) x
      left join public.expense_categories c on c.id = x.category_id), '[]'::jsonb);
    if (_f->>'salary_full_kobo')::bigint > 0 then
      _costs := _costs || jsonb_build_array(jsonb_build_object('category', 'Salaries (full bill)', 'kobo', (_f->>'salary_full_kobo')::bigint, 'count', (_f->>'headcount')::int,
        'items', jsonb_build_array(jsonb_build_object('label', (_f->>'headcount') || ' staff on salary, counted in full from the first day of the cycle'
          || case when (_f->>'closed')::boolean then ' (paid at ' || (_f->>'salary_pct') || '%)' else '' end, 'kobo', (_f->>'salary_full_kobo')::bigint, 'on', _s, 'auto', true))));
    end if;
    return jsonb_build_object('cycle', _s, 'end', _e, 'new', true,
      'gross_kobo', (_f->>'revenue_kobo')::bigint, 'commission_kobo', (_f->>'commission_kobo')::bigint,
      'revenue_kobo', (_f->>'company_revenue_kobo')::bigint, 'costs_kobo', (_f->>'company_costs_kobo')::bigint,
      'profit_kobo', (_f->>'profit_kobo')::bigint, 'costs', _costs, 'closed', (_f->>'closed')::boolean, 'result', _f->'result');
  end if;
  select coalesce(sum(gross_kobo - refunded_kobo), 0) into _rev from public.daily_sales_summary where day between _s and _e;
  _costs := coalesce((select jsonb_agg(jsonb_build_object('category', coalesce(c.name, 'Other'), 'kobo', x.v, 'count', x.n, 'items', x.items) order by x.v desc)
    from (select e.category_id, sum(e.amount_kobo) v, count(*) n,
                 jsonb_agg(jsonb_build_object('label', e.label, 'kobo', e.amount_kobo, 'on', e.spent_on, 'auto', e.source_key is not null) order by e.spent_on, e.amount_kobo desc) items
            from public.expenses e where e.status = 'approved' and e.spent_on between _s and _e group by e.category_id) x
    left join public.expense_categories c on c.id = x.category_id), '[]'::jsonb);
  return jsonb_build_object('cycle', _s, 'end', _e, 'new', false, 'gross_kobo', _rev, 'commission_kobo', 0, 'revenue_kobo', _rev,
    'costs_kobo', coalesce((select sum(amount_kobo) from public.expenses where status = 'approved' and spent_on between _s and _e), 0),
    'profit_kobo', _rev - coalesce((select sum(amount_kobo) from public.expenses where status = 'approved' and spent_on between _s and _e), 0),
    'costs', _costs, 'closed', false, 'result', null);
end $$;
revoke all on function private.pm_cycle(date) from public, anon, authenticated;

-- _month: any date inside the cycle wanted (null = this cycle).
create or replace function public.admin_profit_month(_month date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(coalesce(_month, private.today_lagos())); _cur date := private.ia_period_start(private.today_lagos()); _c jsonb; _e date;
begin
  if not private.is_super_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _s > _cur then _s := _cur; end if;
  _c := private.pm_cycle(_s); _e := (_c->>'end')::date;
  return _c || jsonb_build_object('month', _s, 'to_date', least(_e, private.today_lagos()),
    'by_mode', coalesce((select jsonb_object_agg(mode, v) from (select mode, sum(gross_kobo - refunded_kobo) v from public.daily_sales_summary where day between _s and _e group by mode) x), '{}'::jsonb),
    'salary_now_kobo', coalesce((select sum(full_kobo) from private.salary_roster()), 0),
    'salary_now_count', (select count(*) from private.salary_roster()),
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', g.s, 'end', private.ia_period_end(g.s), 'revenue_kobo', (p->>'revenue_kobo')::bigint, 'costs_kobo', (p->>'costs_kobo')::bigint) order by g.s)
      from (select (_cur - make_interval(months => k))::date s from generate_series(0, 5) k) g cross join lateral (select private.pm_cycle(g.s) p) y), '[]'::jsonb));
end $$;
revoke all on function public.admin_profit_month(date) from public, anon;
grant execute on function public.admin_profit_month(date) to authenticated;
