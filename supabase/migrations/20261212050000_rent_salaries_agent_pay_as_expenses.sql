-- Owner, 12 Dec 2026: count every running cost as an expense, so the dashboard shows real profit.
--   * Rent: the ₦1,800,000 rent (start-up costs, 21 Oct) covers 10 Nov 2026 – 9 Nov 2027. ₦150,000 is booked on the 10th of each month.
--   * Salaries: on each payday (the 10th) one "Salaries" expense for the month just worked, from the staff still on salary.
--     November 2026 (paid 10 Dec): ₦850,000 for 12 staff.
--   * Agent pay: delivery agent target pay and partner payouts become expenses when admin marks them paid.
--   * Start-up recovery keeps rent as its own target, so rent expenses are left out of that measure (no double counting).

alter table public.expenses add column if not exists source_key text;
create unique index if not exists expenses_source_key_uidx on public.expenses (source_key) where source_key is not null;

insert into public.expense_categories (name) values ('Rent'), ('Agent pay'), ('Salaries') on conflict (name) do nothing;

insert into public.settings (key, value) values ('scheduled_costs', jsonb_build_object(
  'rent', jsonb_build_object('total_kobo', 180000000, 'months', 12, 'start', '2026-11-10', 'label', 'Shop rent'),
  'salaries', jsonb_build_object('enabled', true, 'first_month', '2026-11-01', 'payday', 10)))
on conflict (key) do nothing;

create or replace function private.post_cost(_key text, _category text, _label text, _amount bigint, _on date) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare _cat uuid;
begin
  if _amount is null or _amount <= 0 then return false; end if;
  select id into _cat from public.expense_categories where name = _category;
  insert into public.expenses (category_id, label, amount_kobo, spent_on, status, decided_at, decision_note, source_key)
  values (_cat, left(_label, 200), _amount, _on, 'approved', now(), 'Recorded automatically', _key)
  on conflict (source_key) where source_key is not null do nothing;
  return found;
end $$;
revoke all on function private.post_cost(text, text, text, bigint, date) from public, anon, authenticated;

-- Books rent instalments and salaries that are due by today. Safe to run any number of times.
create or replace function public.post_scheduled_costs() returns integer language plpgsql security definer set search_path = ''
as $$
declare _c jsonb := coalesce((select value from public.settings where key = 'scheduled_costs'), '{}'::jsonb); _r jsonb; _s jsonb;
        _today date := private.today_lagos(); _start date; _months int; _total bigint; _each bigint; _k int; _on date; _n int := 0;
        _m date; _pay int; _sum bigint; _cnt int;
begin
  _r := _c->'rent';
  if _r is not null then
    _start := (_r->>'start')::date; _months := (_r->>'months')::int; _total := (_r->>'total_kobo')::bigint; _each := _total / _months;
    for _k in 0 .. _months - 1 loop
      _on := (_start + make_interval(months => _k))::date;
      exit when _on > _today;
      if private.post_cost('rent-' || _start || '-' || _k, 'Rent',
           coalesce(_r->>'label', 'Rent') || ': month ' || (_k + 1) || ' of ' || _months || ' (' || to_char(_on, 'FMDD Mon YYYY') || ' – ' || to_char((_on + interval '1 month')::date - 1, 'FMDD Mon YYYY') || ')',
           case when _k = _months - 1 then _total - _each * (_months - 1) else _each end, _on) then _n := _n + 1; end if;
    end loop;
  end if;

  _s := _c->'salaries';
  if coalesce((_s->>'enabled')::boolean, false) then
    _pay := coalesce((_s->>'payday')::int, 10);
    _m := (_s->>'first_month')::date;
    while (_m + interval '1 month')::date + (_pay - 1) <= _today loop
      select coalesce(sum(base_salary_kobo), 0), count(*) into _sum, _cnt from public.staff_pay where active and coalesce(base_salary_kobo, 0) > 0;
      if private.post_cost('salaries-' || to_char(_m, 'YYYY-MM'), 'Salaries',
           'Salaries for ' || to_char(_m, 'FMMonth YYYY') || ' (' || _cnt || ' staff on salary)', _sum, (_m + interval '1 month')::date + (_pay - 1)) then _n := _n + 1; end if;
      _m := (_m + interval '1 month')::date;
    end loop;
  end if;
  return _n;
end $$;
revoke all on function public.post_scheduled_costs() from public, anon, authenticated;
-- 09:23 Lagos daily (books on the 10th; later runs do nothing).
select cron.schedule('post-scheduled-costs', '23 8 * * *', 'select public.post_scheduled_costs()');

-- Agent pay becomes an expense when it is marked paid.
create or replace function private.ia_pay_expense() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform private.post_cost('ia-pay-' || new.user_id || '-' || new.period_start, 'Agent pay',
      'Delivery agent target pay: ' || coalesce((select full_name from public.profiles where id = new.user_id), 'agent') || ' (' || to_char(new.period_start, 'FMDD Mon') || ' – ' || to_char(new.period_end, 'FMDD Mon YYYY') || ')',
      new.pay_kobo, coalesce((new.paid_at at time zone 'Africa/Lagos')::date, private.today_lagos()));
  end if;
  return new;
end $$;
drop trigger if exists inhouse_agent_periods_expense on public.inhouse_agent_periods;
create trigger inhouse_agent_periods_expense after update of status on public.inhouse_agent_periods for each row execute function private.ia_pay_expense();

create or replace function private.xa_pay_expense() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform private.post_cost('xa-payout-' || new.id, 'Agent pay',
      'Partner pay: ' || coalesce((select full_name from public.profiles where id = new.agent_id), 'partner') ||
      case when new.kind = 'weekly' and new.week_start is not null then ' (week of ' || to_char(new.week_start, 'FMDD Mon YYYY') || ')' else ' (' || replace(new.kind, '_', ' ') || ')' end,
      new.amount_kobo, coalesce((new.paid_at at time zone 'Africa/Lagos')::date, private.today_lagos()));
  end if;
  return new;
end $$;
drop trigger if exists external_agent_payouts_expense on public.external_agent_payouts;
create trigger external_agent_payouts_expense after update of status on public.external_agent_payouts for each row execute function private.xa_pay_expense();
revoke all on function private.ia_pay_expense(), private.xa_pay_expense() from public, anon, authenticated;

-- Start-up recovery: rent has its own target, so rent expenses must not also reduce the profit measured against it.
create or replace function private.recovery_core() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _cap bigint; _rent bigint; _rev bigint; _tx bigint; _first date; _exp bigint; _m bigint;
        _today date := private.today_lagos(); _days int; _wrev bigint; _wexp bigint; _avg bigint; _cp numeric; _rp numeric;
        _rentcat uuid := (select id from public.expense_categories where name = 'Rent');
begin
  select coalesce(sum(amount_kobo) filter (where kind = 'capital'), 0), coalesce(sum(amount_kobo) filter (where kind = 'rent'), 0)
    into _cap, _rent from public.capital_entries where status = 'approved';
  select coalesce(sum(gross_kobo - refunded_kobo), 0), coalesce(sum(txn_count), 0), min(day) into _rev, _tx, _first from public.daily_sales_summary;
  select coalesce(sum(amount_kobo), 0) into _exp from public.expenses where status = 'approved' and category_id is distinct from _rentcat;
  _m := _rev - _exp;
  _days := case when _first is null then 1 else greatest(1, least(30, _today - _first + 1)) end;
  select coalesce(sum(gross_kobo - refunded_kobo), 0) into _wrev from public.daily_sales_summary where day > _today - _days;
  select coalesce(sum(amount_kobo), 0) into _wexp from public.expenses where status = 'approved' and spent_on > _today - _days and category_id is distinct from _rentcat;
  _avg := (_wrev - _wexp) / _days;
  _cp := case when _cap = 0 then 0 else least(100, greatest(0, _m)::numeric * 100 / _cap) end;
  _rp := case when _rent = 0 then 0 else least(100, greatest(0, _m - _cap)::numeric * 100 / _rent) end;
  return jsonb_build_object('basis', 'profit', 'capital_kobo', _cap, 'rent_kobo', _rent, 'revenue_kobo', _rev, 'expenses_kobo', _exp,
    'measured_kobo', _m, 'avg_daily_kobo', _avg, 'days_used', _days, 'txn_count', _tx,
    'capital_pct', round(_cp, 1), 'rent_pct', round(_rp, 1),
    'capital_recovered', (_cap > 0 and _m >= _cap),
    'rent_recovered', (_rent > 0 and _cap > 0 and _m >= _cap + _rent),
    'both_recovered', (_cap > 0 and _rent > 0 and _m >= _cap + _rent));
end $$;

-- Profit for one calendar month: money in, every cost by type, and the result. Super admin only.
create or replace function public.admin_profit_month(_month date) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _s date := date_trunc('month', coalesce(_month, private.today_lagos()))::date; _e date; _rev bigint; _refund bigint;
begin
  if not private.is_super_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  _e := (_s + interval '1 month')::date - 1;
  select coalesce(sum(gross_kobo), 0), coalesce(sum(refunded_kobo), 0) into _rev, _refund from public.daily_sales_summary where day between _s and _e;
  return jsonb_build_object('month', _s, 'end', _e, 'to_date', least(_e, private.today_lagos()),
    'revenue_kobo', _rev - _refund, 'refunds_kobo', _refund,
    'by_mode', coalesce((select jsonb_object_agg(mode, v) from (select mode, sum(gross_kobo - refunded_kobo) v from public.daily_sales_summary where day between _s and _e group by mode) x), '{}'::jsonb),
    'costs', coalesce((select jsonb_agg(jsonb_build_object('category', coalesce(c.name, 'Other'), 'kobo', x.v, 'count', x.n,
        'items', x.items) order by x.v desc)
      from (select e.category_id, sum(e.amount_kobo) v, count(*) n,
                   jsonb_agg(jsonb_build_object('label', e.label, 'kobo', e.amount_kobo, 'on', e.spent_on, 'auto', e.source_key is not null) order by e.spent_on, e.amount_kobo desc) items
              from public.expenses e where e.status = 'approved' and e.spent_on between _s and _e group by e.category_id) x
      left join public.expense_categories c on c.id = x.category_id), '[]'::jsonb),
    'costs_kobo', coalesce((select sum(amount_kobo) from public.expenses where status = 'approved' and spent_on between _s and _e), 0),
    'salary_now_kobo', coalesce((select sum(base_salary_kobo) from public.staff_pay where active), 0),
    'salary_now_count', (select count(*) from public.staff_pay where active and coalesce(base_salary_kobo, 0) > 0),
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'revenue_kobo', r, 'costs_kobo', c) order by m) from (
        select g::date m,
               (select coalesce(sum(gross_kobo - refunded_kobo), 0) from public.daily_sales_summary where day between g::date and (g + interval '1 month')::date - 1) r,
               (select coalesce(sum(amount_kobo), 0) from public.expenses where status = 'approved' and spent_on between g::date and (g + interval '1 month')::date - 1) c
          from generate_series((date_trunc('month', private.today_lagos()) - interval '5 months'), date_trunc('month', private.today_lagos()), interval '1 month') g) y), '[]'::jsonb));
end $$;
revoke all on function public.admin_profit_month(date) from public, anon;
grant execute on function public.admin_profit_month(date) to authenticated;

-- Book what is already due: rent for 10 Nov and 10 Dec, November salaries (paid 10 Dec).
select public.post_scheduled_costs();

-- Follow-up (applied as salaries_book_in_month_worked): salaries are booked on the last day of the month worked
-- (November salaries, paid 10 Dec, count in November); key 'salary-month-YYYY-MM'. The first booking dated 10 Dec was voided.
create or replace function public.post_scheduled_costs() returns integer language plpgsql security definer set search_path = ''
as $$
declare _c jsonb := coalesce((select value from public.settings where key = 'scheduled_costs'), '{}'::jsonb); _r jsonb; _s jsonb;
        _today date := private.today_lagos(); _start date; _months int; _total bigint; _each bigint; _k int; _on date; _n int := 0;
        _m date; _pay int; _sum bigint; _cnt int; _payday date;
begin
  _r := _c->'rent';
  if _r is not null then
    _start := (_r->>'start')::date; _months := (_r->>'months')::int; _total := (_r->>'total_kobo')::bigint; _each := _total / _months;
    for _k in 0 .. _months - 1 loop
      _on := (_start + make_interval(months => _k))::date;
      exit when _on > _today;
      if private.post_cost('rent-' || _start || '-' || _k, 'Rent',
           coalesce(_r->>'label', 'Rent') || ': month ' || (_k + 1) || ' of ' || _months || ' (' || to_char(_on, 'FMDD Mon YYYY') || ' – ' || to_char((_on + interval '1 month')::date - 1, 'FMDD Mon YYYY') || ')',
           case when _k = _months - 1 then _total - _each * (_months - 1) else _each end, _on) then _n := _n + 1; end if;
    end loop;
  end if;
  _s := _c->'salaries';
  if coalesce((_s->>'enabled')::boolean, false) then
    _pay := coalesce((_s->>'payday')::int, 10);
    _m := (_s->>'first_month')::date;
    loop
      _payday := (_m + interval '1 month')::date + (_pay - 1);
      exit when _payday > _today;
      select coalesce(sum(base_salary_kobo), 0), count(*) into _sum, _cnt from public.staff_pay where active and coalesce(base_salary_kobo, 0) > 0;
      if private.post_cost('salary-month-' || to_char(_m, 'YYYY-MM'), 'Salaries',
           'Salaries for ' || to_char(_m, 'FMMonth YYYY') || ', paid ' || to_char(_payday, 'FMDD Mon YYYY') || ' (' || _cnt || ' staff on salary)',
           _sum, (_m + interval '1 month')::date - 1) then _n := _n + 1; end if;
      _m := (_m + interval '1 month')::date;
    end loop;
  end if;
  return _n;
end $$;
revoke all on function public.post_scheduled_costs() from public, anon, authenticated;
update public.expenses set status = 'voided', voided_at = now(), void_reason = 'Re-booked in the month worked (30 Nov)' where source_key = 'salaries-2026-11' and status = 'approved';
select public.post_scheduled_costs();
