-- Owner, 14 Dec 2026: delivery agents become MARKETING AGENTS, paid on commission only.
--   * No targets to choose. The rate comes from the clothes their clients paid for in the cycle (10th to the 9th):
--       under 200 clothes: 30%; 200: 35%; +0.5% for every further 50 clothes; 40% from 700 clothes.
--   * Applies from the cycle that started on 10 December 2026.
--   * Money counted is what the client actually paid for the clothes (short payments pay less commission), in the cycle
--     the order was paid off. If a payment is corrected later (refund, extra payment, cancellation), the difference is
--     recorded as an adjustment in the next cycle, with a note, and the commission follows it.
--   * Every active staff member with the marketing agent role (database key: delivery_agent) is on commission
--     automatically. Salary only comes from another role (washer, secretary...), set in staff pay.
--   * Pure marketing agents no longer see company spending.
--   * Agent agreement can be accepted without an agent application.

-- ---------------------------------------------------------------- settings
update public.settings
   set value = (value - 'curve' - 'miss_pct' - 'min_target' - 'max_target' - 'step' - 'review_months' - 'early_review_multiple')
               || jsonb_build_object('scale', jsonb_build_object('below_pct', 30, 'from_units', 200, 'from_pct', 35,
                                                                 'step_units', 50, 'step_pct', 0.5, 'max_pct', 40))
 where key = 'inhouse_agents';

-- ---------------------------------------------------------------- rate
create or replace function private.ia_pct(_units integer) returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare _s jsonb := private.ia_cfg()->'scale';
begin
  if coalesce(_units, 0) < (_s->>'from_units')::int then return (_s->>'below_pct')::numeric; end if;
  return least((_s->>'max_pct')::numeric,
               (_s->>'from_pct')::numeric + floor((_units - (_s->>'from_units')::int) / (_s->>'step_units')::numeric) * (_s->>'step_pct')::numeric);
end $$;

-- Clothes needed for the next rate step (null at the top rate).
create or replace function private.ia_next_step(_units integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s jsonb := private.ia_cfg()->'scale'; _from int := (_s->>'from_units')::int; _step int := (_s->>'step_units')::int; _next int;
begin
  if private.ia_pct(_units) >= (_s->>'max_pct')::numeric then return null; end if;
  _next := case when _units < _from then _from else _from + (floor((_units - _from)::numeric / _step)::int + 1) * _step end;
  return jsonb_build_object('units', _next, 'needed', _next - _units, 'pct', private.ia_pct(_next));
end $$;

-- ---------------------------------------------------------------- commission lines (the audit trail)
alter table public.inhouse_agent_periods add column if not exists adjust_kobo bigint not null default 0;

create table if not exists public.ia_commission_lines (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null,
  kind text not null check (kind in ('order', 'adjustment', 'carry')),
  order_id uuid references public.orders(id) on delete set null,
  units integer not null default 0,
  paid_kobo bigint not null,
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists ia_commission_lines_one_order on public.ia_commission_lines (order_id) where kind = 'order';
create index if not exists ia_commission_lines_user on public.ia_commission_lines (user_id, period_start);
alter table public.ia_commission_lines enable row level security;
drop policy if exists ia_commission_lines_read on public.ia_commission_lines;
create policy ia_commission_lines_read on public.ia_commission_lines for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
revoke insert, update, delete on public.ia_commission_lines from anon, authenticated;

-- What counts for commission on an order right now: money received for the clothes (instant fee excluded).
create or replace function private.ia_order_value(_order uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select case when o.status = 'cancelled' then 0 else greatest(0, private.items_paid(o.id) - coalesce(o.instant_fee_kobo, 0)) end
    from public.orders o where o.id = _order
$$;

-- Orders paid off in a cycle for an agent, not already counted in another cycle.
create or replace function private.ia_period_orders(_agent uuid, _from date, _to date)
returns table (order_id uuid, order_no bigint, customer_id uuid, client text, paid_on date, units integer, paid_kobo bigint)
language sql stable security definer set search_path = ''
as $$
  select x.order_id, x.order_no, x.customer_id, c.full_name, x.paid_on, x.units, private.ia_order_value(x.order_id)
    from private.xa_paid_orders(_agent, _from, _to) x
    left join public.profiles c on c.id = x.customer_id
   where not exists (select 1 from public.ia_commission_lines l where l.order_id = x.order_id and l.kind = 'order')
$$;

-- Corrections waiting to be applied: counted orders whose paid amount has changed since.
create or replace function private.ia_pending_adjustments(_agent uuid)
returns table (order_id uuid, order_no bigint, client text, counted_in date, diff_kobo bigint)
language sql stable security definer set search_path = ''
as $$
  select l.order_id, o.order_no, c.full_name, min(l.period_start) filter (where l.kind = 'order'),
         private.ia_order_value(l.order_id) - sum(l.paid_kobo)
    from public.ia_commission_lines l
    join public.orders o on o.id = l.order_id
    left join public.profiles c on c.id = o.customer_id
   where l.user_id = _agent and l.order_id is not null
   group by l.order_id, o.order_no, c.full_name
  having private.ia_order_value(l.order_id) - sum(l.paid_kobo) <> 0
$$;

-- ---------------------------------------------------------------- everyone with the role is on commission
insert into public.inhouse_agent_plans (user_id, active, first_period)
select r.user_id, true, private.ia_current_period()
  from public.user_roles r join public.profiles p on p.id = r.user_id
 where r.role = 'delivery_agent' and coalesce(p.status, 'active') = 'active'
on conflict (user_id) do update set active = true, updated_at = now();

create or replace function private.ia_role_sync() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.role = 'delivery_agent' then
    insert into public.inhouse_agent_plans (user_id, active, first_period, enrolled_by)
    values (new.user_id, true, private.ia_current_period(), new.granted_by)
    on conflict (user_id) do update set active = true, updated_at = now();
  elsif tg_op = 'DELETE' and old.role = 'delivery_agent' then
    update public.inhouse_agent_plans set active = false, updated_at = now() where user_id = old.user_id;
  end if;
  return null;
end $$;
drop trigger if exists user_roles_ia_sync on public.user_roles;
create trigger user_roles_ia_sync after insert or delete on public.user_roles for each row execute function private.ia_role_sync();

-- ---------------------------------------------------------------- agent: my commission
create or replace function public.ia_me() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _s date := private.ia_current_period(); _e date; _from date; _units int; _paid bigint; _n int;
        _adj bigint; _carry bigint; _pct numeric; _today date := private.today_lagos(); _days int; _gone int;
        _pu int; _pp bigint; _ppct numeric;
begin
  select * into _p from public.inhouse_agent_plans where user_id = auth.uid();
  if not found or not _p.active then return null; end if;
  _e := private.ia_period_end(_s); _from := greatest(_s, _p.first_period);
  select coalesce(sum(units), 0), coalesce(sum(paid_kobo), 0), count(*) into _units, _paid, _n from private.ia_period_orders(_p.user_id, _from, _e);
  select coalesce(sum(diff_kobo), 0) into _adj from private.ia_pending_adjustments(_p.user_id);
  select coalesce(sum(paid_kobo), 0) into _carry from public.ia_commission_lines where user_id = _p.user_id and period_start = _s and kind = 'carry';
  _pct := private.ia_pct(_units);
  _days := _e - _s + 1; _gone := greatest(1, least(_days, _today - _s + 1));
  _pu := round(_units::numeric * _days / _gone)::int; _pp := round(_paid::numeric * _days / _gone)::bigint; _ppct := private.ia_pct(_pu);
  return jsonb_build_object(
    'scale', private.ia_cfg()->'scale', 'first_period', _p.first_period,
    'period', jsonb_build_object('start', _s, 'end', _e, 'days', _days, 'days_gone', _gone, 'days_left', greatest(0, _e - _today), 'started', _today >= _s),
    'units', _units, 'paid_kobo', _paid, 'orders', _n, 'pct', _pct,
    'adjust_kobo', _adj + _carry,
    'earned_kobo', greatest(0, round((_paid + _adj + _carry) * _pct / 100))::bigint,
    'next_step', private.ia_next_step(_units),
    'projection', jsonb_build_object('units', _pu, 'paid_kobo', _pp, 'pct', _ppct,
       'earned_kobo', greatest(0, round((_pp + _adj + _carry) * _ppct / 100))::bigint),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('order_no', x.order_no, 'client', x.client, 'paid_on', x.paid_on, 'units', x.units, 'paid_kobo', x.paid_kobo) order by x.paid_on desc, x.order_no desc)
                        from private.ia_period_orders(_p.user_id, _from, _e) x), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('order_no', a.order_no, 'client', a.client, 'counted_in', a.counted_in, 'diff_kobo', a.diff_kobo))
                        from private.ia_pending_adjustments(_p.user_id) a), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('name', c.full_name, 'since', a.set_at,
          'paid_kobo', (select coalesce(sum(x.paid_kobo), 0) from private.ia_period_orders(_p.user_id, _from, _e) x where x.customer_id = a.customer_id),
          'owed_kobo', (select coalesce(sum(private.order_amount_due(o)), 0) from public.orders o
                         where o.customer_id = a.customer_id and o.created_at >= a.set_at and o.status <> 'cancelled' and o.items_total_kobo > 0),
          'orders', (select count(*) from public.orders o where o.customer_id = a.customer_id and o.created_at >= a.set_at and o.status <> 'cancelled'))
          order by c.full_name)
        from public.client_attributions a join public.profiles c on c.id = a.customer_id where a.agent_id = _p.user_id), '[]'::jsonb),
    'unpaid', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'client', c.full_name, 'status', o.status, 'due_kobo', private.order_amount_due(o)) order by o.created_at)
                         from public.client_attributions a join public.orders o on o.customer_id = a.customer_id and o.created_at >= a.set_at
                         join public.profiles c on c.id = o.customer_id
                        where a.agent_id = _p.user_id and o.status <> 'cancelled' and o.items_total_kobo > 0 and private.order_amount_due(o) > 0), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('period_start', x.period_start, 'period_end', x.period_end, 'units', x.units,
          'paid_kobo', x.revenue_kobo, 'adjust_kobo', x.adjust_kobo, 'orders', x.orders, 'pct', x.pct, 'pay_kobo', x.pay_kobo,
          'status', x.status, 'paid_at', x.paid_at, 'reference', x.reference) order by x.period_start desc)
        from public.inhouse_agent_periods x where x.user_id = _p.user_id), '[]'::jsonb));
end $$;

create or replace function public.ia_set_target(_units integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$ begin raise exception 'targets_removed' using errcode = 'P0001'; end $$;

-- ---------------------------------------------------------------- close a cycle
create or replace function private.ia_close_period(_start date) returns integer
language plpgsql security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _e date := private.ia_period_end(_start); _units int; _paid bigint; _n int; _adj bigint; _pct numeric;
        _pay bigint; _net bigint; _done int := 0; _name text; _next date := (_start + interval '1 month')::date; _first date;
begin
  if _start <> private.ia_period_start(_start) then raise exception 'not_a_period_start' using errcode = 'P0001'; end if;
  if _e >= private.today_lagos() then raise exception 'period_not_over' using errcode = 'P0001'; end if;
  for _p in select * from public.inhouse_agent_plans pl where pl.active and pl.first_period <= _e
             and not exists (select 1 from public.inhouse_agent_periods x where x.user_id = pl.user_id and x.period_start = _start) for update
  loop
    _first := greatest(_start, _p.first_period);
    insert into public.ia_commission_lines (user_id, period_start, kind, order_id, units, paid_kobo)
    select _p.user_id, _start, 'order', x.order_id, x.units, x.paid_kobo from private.ia_period_orders(_p.user_id, _first, _e) x;
    insert into public.ia_commission_lines (user_id, period_start, kind, order_id, units, paid_kobo, note)
    select _p.user_id, _start, 'adjustment', a.order_id, 0, a.diff_kobo,
           'Order #' || a.order_no || ' (counted ' || to_char(a.counted_in, 'FMDD Mon') || '): payment ' || case when a.diff_kobo > 0 then 'increased' else 'reduced' end || ' by ' || private.naira(abs(a.diff_kobo))
      from private.ia_pending_adjustments(_p.user_id) a;
    select coalesce(sum(units) filter (where kind = 'order'), 0), coalesce(sum(paid_kobo) filter (where kind = 'order'), 0),
           count(*) filter (where kind = 'order'), coalesce(sum(paid_kobo) filter (where kind <> 'order'), 0)
      into _units, _paid, _n, _adj from public.ia_commission_lines where user_id = _p.user_id and period_start = _start;
    _pct := private.ia_pct(_units);
    _net := _paid + _adj;
    _pay := greatest(0, round(_net * _pct / 100))::bigint;
    if _net < 0 then
      insert into public.ia_commission_lines (user_id, period_start, kind, paid_kobo, note)
      values (_p.user_id, _next, 'carry', _net, 'Carried from ' || to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ' (corrections larger than that cycle''s payments)');
    end if;
    insert into public.inhouse_agent_periods (user_id, period_start, period_end, target_units, units, revenue_kobo, adjust_kobo, orders, hit, pct, pay_kobo, status)
    values (_p.user_id, _start, _e, (private.ia_cfg()->'scale'->>'from_units')::int, _units, _paid, _adj, _n,
            _units >= (private.ia_cfg()->'scale'->>'from_units')::int, _pct, _pay, case when _pay > 0 then 'due' else 'none' end);
    select full_name into _name from public.profiles where id = _p.user_id;
    if _pay > 0 then
      perform private.ia_notify_admin('Marketing agent commission due: ' || coalesce(_name, 'agent') || ' · ' || private.naira(_pay),
        jsonb_build_array(to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ': ' || coalesce(_name, 'agent') || '''s clients paid for ' || _units || ' clothes (' || private.naira(_paid) || ').',
          case when _adj <> 0 then 'Corrections from earlier cycles: ' || case when _adj > 0 then '+' else '-' end || private.naira(abs(_adj)) || '.' else '' end,
          'Rate ' || _pct || '%: pay ' || private.naira(_pay) || '.',
          'Pay to: ' || coalesce((select bank_name || ' · ' || bank_account_number || ' · ' || bank_account_name from public.staff_profiles where user_id = _p.user_id), 'bank details missing in staff profile'),
          'After paying, mark it paid in Marketing agent pay.'), 'ia-due-' || _p.user_id || '-' || _start);
    end if;
    perform private.ia_email(_p.user_id, 'Your commission for ' || to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon') || ': ' || private.naira(_pay),
      jsonb_build_array('Your clients paid for ' || _units || ' clothes this cycle, a total of ' || private.naira(_paid) || '.',
        'That puts you on ' || _pct || '%, so your commission is ' || private.naira(_pay) || '.',
        case when _adj <> 0 then 'This includes corrections to earlier payments: ' || case when _adj > 0 then '+' else '-' end || private.naira(abs(_adj)) || '. Open the app to see each one.' else '' end,
        case when _pay > 0 then 'The super admin will pay it and you will get a confirmation.' else '' end),
      'ia-month-' || _p.user_id || '-' || _start);
    _done := _done + 1;
  end loop;
  return _done;
end $$;

-- ---------------------------------------------------------------- reminders (last 3 days of a cycle)
create or replace function public.ia_send_reminders() returns integer
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_current_period(); _e date := private.ia_period_end(private.ia_current_period()); _left int; _p public.inhouse_agent_plans;
        _units int; _paid bigint; _pct numeric; _step jsonb; _n int := 0;
begin
  _left := _e - private.today_lagos();
  if _left < 0 or _left > 2 or private.today_lagos() < _s then return 0; end if;
  for _p in select * from public.inhouse_agent_plans where active and first_period <= _e loop
    select coalesce(sum(units), 0), coalesce(sum(paid_kobo), 0) into _units, _paid from private.ia_period_orders(_p.user_id, greatest(_s, _p.first_period), _e);
    _pct := private.ia_pct(_units); _step := private.ia_next_step(_units);
    perform private.ia_email(_p.user_id,
      _units || ' clothes · ' || _pct || '% · ' || (_left + 1) || ' day' || case when _left = 0 then '' else 's' end || ' left',
      jsonb_build_array('Your clients have paid for ' || _units || ' clothes (' || private.naira(_paid) || ') this cycle, which ends on ' || to_char(_e, 'FMDD Mon') || '.',
        case when _step is null then 'You are on the top rate of ' || _pct || '%. Every naira your clients pay now earns you the most.'
             else (_step->>'needed') || ' more clothes takes you to ' || (_step->>'pct') || '% on everything your clients paid this cycle.' end,
        'Call clients whose clothes are ready but unpaid: they count once they pay.'),
      'ia-remind-' || _p.user_id || '-' || private.today_lagos());
    _n := _n + 1;
  end loop;
  return _n;
end $$;

-- ---------------------------------------------------------------- admin
create or replace function public.admin_ia_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s date := private.ia_current_period(); _e date := private.ia_period_end(private.ia_current_period());
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object('period_start', _s, 'period_end', _e, 'scale', private.ia_cfg()->'scale',
    'agents', coalesce((select jsonb_agg(a.r order by a.r->>'name') from (
        select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
          'roles', (select jsonb_agg(r.role::text) from public.user_roles r where r.user_id = p.id),
          'salary_on', coalesce(sp.active, false), 'salary_kobo', case when sp.active then sp.base_salary_kobo end,
          'clients', (select count(*) from public.client_attributions ca where ca.agent_id = p.id),
          'units', t.units, 'paid_kobo', t.paid, 'pct', private.ia_pct(t.units),
          'adjust_kobo', (select coalesce(sum(diff_kobo), 0) from private.ia_pending_adjustments(p.id)),
          'earned_kobo', greatest(0, round((t.paid + (select coalesce(sum(diff_kobo), 0) from private.ia_pending_adjustments(p.id))) * private.ia_pct(t.units) / 100))::bigint) r
        from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
        left join public.staff_pay sp on sp.user_id = p.id
        cross join lateral (select coalesce(sum(x.units), 0)::int units, coalesce(sum(x.paid_kobo), 0)::bigint paid
                              from private.ia_period_orders(p.id, greatest(_s, pl.first_period), _e) x) t
       where pl.active and coalesce(p.status, 'active') = 'active') a), '[]'::jsonb),
    'due', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', p.full_name, 'period_start', x.period_start, 'period_end', x.period_end,
        'units', x.units, 'pct', x.pct, 'revenue_kobo', x.revenue_kobo, 'adjust_kobo', x.adjust_kobo, 'pay_kobo', x.pay_kobo, 'status', x.status,
        'paid_at', x.paid_at, 'reference', x.reference,
        'bank', (select sp2.bank_name || ' · ' || sp2.bank_account_number || ' · ' || sp2.bank_account_name from public.staff_profiles sp2 where sp2.user_id = x.user_id))
        order by (x.status = 'due') desc, x.period_start desc)
      from public.inhouse_agent_periods x join public.profiles p on p.id = x.user_id where x.status in ('due', 'paid', 'cancelled')), '[]'::jsonb));
end $$;

-- Payment email: point to the commission page.
create or replace function private.ia_email(_user uuid, _heading text, _lines jsonb, _key text) returns void
language plpgsql security definer set search_path = ''
as $$
declare _p public.profiles;
begin
  _lines := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(_lines) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> '');
  select * into _p from public.profiles where id = _user;
  insert into public.user_notifications (user_id, title, body, kind) values (_user, left(_heading, 140), _lines->>0, 'target');
  if _p.email is not null and _p.email not like '%.invalid' then
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (_user, _p.email, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
            'cta_url', 'https://laundrypoint.app/staff/my-target', 'cta_label', 'Open my commission'), _key)
    on conflict (idempotency_key) do nothing;
  end if;
end $$;

create or replace function private.ia_notify_admin(_heading text, _lines jsonb, _key text) returns void
language plpgsql security definer set search_path = ''
as $$
declare _e text;
begin
  _lines := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(_lines) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> '');
  for _e in select distinct lower(trim(x)) from jsonb_array_elements_text(coalesce(private.ia_cfg()->'notify_admin', '[]'::jsonb)) x where trim(x) like '%@%.%' loop
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (null, _e, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
            'cta_url', 'https://laundrypoint.app/admin/inhouse-agents', 'cta_label', 'Open marketing agent pay'), _key || '-' || _e)
    on conflict (idempotency_key) do nothing;
  end loop;
end $$;

create or replace function private.ia_pay_expense() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform private.post_cost('ia-pay-' || new.user_id || '-' || new.period_start, 'Agent pay',
      'Marketing agent commission: ' || coalesce((select full_name from public.profiles where id = new.user_id), 'agent') || ' (' || to_char(new.period_start, 'FMDD Mon') || ' – ' || to_char(new.period_end, 'FMDD Mon YYYY') || ')',
      new.pay_kobo, coalesce((new.paid_at at time zone 'Africa/Lagos')::date, private.today_lagos()));
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- company finances: not for pure marketing agents
create or replace function private.sees_company_money() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_active() and exists (select 1 from public.user_roles where user_id = auth.uid() and role not in ('delivery_agent', 'commission_agent')) $$;

create or replace function public.expense_feed(_limit integer default 50, _before date default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _r jsonb;
begin
  if not private.is_staff() or not private.sees_company_money() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(s.item order by s.sort_day desc, s.sort_ts desc), '[]'::jsonb) into _r from (
    select x.spent_on as sort_day, x.created_at as sort_ts, jsonb_build_object(
      'id', x.id, 'label', x.label, 'category', c.name, 'spent_on', x.spent_on, 'status', x.status,
      'recorded_by', coalesce(rb.full_name, case when x.source_key is not null then 'Automatic' else 'Unknown' end),
      'approved_by', coalesce(ab.full_name, case when x.source_key is not null then 'Automatic' else 'Unknown' end),
      'amount_kobo', x.amount_kobo, 'vendor', x.vendor, 'auto', x.source_key is not null,
      'void_reason', case when x.status = 'voided' then x.void_reason end,
      'decision_note', x.decision_note,
      'proofs', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'path', e.storage_path) order by e.created_at)
                            from public.evidence e where e.expense_id = x.id), '[]'::jsonb)
    ) as item
    from public.expenses x
    left join public.expense_categories c on c.id = x.category_id
    left join public.profiles rb on rb.id = x.entered_by
    left join public.profiles ab on ab.id = x.decided_by
    where x.status in ('approved', 'voided') and (x.decided_by is not null or x.source_key is not null) and (_before is null or x.spent_on < _before)
    order by x.spent_on desc, x.created_at desc
    limit least(greatest(_limit, 1), 100)
  ) s;
  return _r;
end $$;

-- ---------------------------------------------------------------- agent agreement: no application needed
create or replace function public.accept_agent_agreement(_version text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active() or not private.has_role('commission_agent'::public.staff_role) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if _version is distinct from '2026-11-05-v1' then raise exception 'agreement_version_invalid' using errcode = 'P0001'; end if;
  insert into public.agent_agreement_acceptances (user_id, agreement_version, accepted_at)
  values (auth.uid(), _version, now())
  on conflict (user_id) do update set agreement_version = excluded.agreement_version, accepted_at = excluded.accepted_at;
end $$;

-- ---------------------------------------------------------------- grants
do $$
declare f text;
begin
  foreach f in array array['private.ia_pct(integer)', 'private.ia_next_step(integer)', 'private.ia_order_value(uuid)',
    'private.ia_period_orders(uuid, date, date)', 'private.ia_pending_adjustments(uuid)', 'private.ia_role_sync()',
    'private.ia_close_period(date)', 'private.ia_email(uuid, text, jsonb, text)', 'private.ia_notify_admin(text, jsonb, text)',
    'private.ia_pay_expense()', 'private.sees_company_money()']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  foreach f in array array['public.ia_me()', 'public.ia_set_target(integer)', 'public.admin_ia_overview()', 'public.expense_feed(integer, date)', 'public.accept_agent_agreement(text)']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
  execute 'revoke all on function public.ia_send_reminders() from public, anon, authenticated';
end $$;
