-- Owner, 20 Dec 2026: marketing agent commission, version 2 (in force from 20 Dec 2026).
--   Rate by clothes all the agent's clients paid for in the cycle (10th to the 9th):
--     under 100: 20% · 100–199: 30% · 200: 30%, +1% for every further 50 · 40% from 700 (cap).
--   Per client: full rate for orders placed in the first 3 months after the client was linked, half rate from month 4
--   to month 12, nothing after month 12 (the 12-month link window already applies).
--   Subscriptions: 30% of each subscription payment in the first 2 months of the subscription, then 10%, while the
--   client is linked (12 months). Subscription payments do not count toward the clothes total.
--   Orders paid before 20 Dec 2026 keep the rate they were earned at (30%).
--   Every line stores the rate it was paid at, so corrections later use the same rate.
--   Pay terms version 2026-12-20: marketing agents must accept again. Salaried staff keep 2026-12-14.

update public.settings
   set value = value || jsonb_build_object(
     'scale', jsonb_build_object('low_units', 100, 'low_pct', 20, 'below_pct', 30, 'from_units', 200, 'from_pct', 30,
                                 'step_units', 50, 'step_pct', 1, 'max_pct', 40),
     'rules_from', '2026-12-20', 'legacy_pct', 30, 'full_months', 3, 'half_factor', 0.5,
     'sub_first_months', 2, 'sub_first_pct', 30, 'sub_later_pct', 10)
 where key = 'inhouse_agents';

update public.settings set value = value || jsonb_build_object('terms_version', '2026-12-20', 'salary_terms_version', '2026-12-14')
 where key = 'company_cycle';

-- ---------------------------------------------------------------- rate by volume
create or replace function private.ia_pct(_units integer) returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare _s jsonb := private.ia_cfg()->'scale'; _u int := coalesce(_units, 0);
begin
  if _u < coalesce((_s->>'low_units')::int, 0) then return (_s->>'low_pct')::numeric; end if;
  if _u < (_s->>'from_units')::int then return (_s->>'below_pct')::numeric; end if;
  return least((_s->>'max_pct')::numeric,
               (_s->>'from_pct')::numeric + floor((_u - (_s->>'from_units')::int) / (_s->>'step_units')::numeric) * (_s->>'step_pct')::numeric);
end $$;

-- The next clothes count at which the rate goes up (null at the cap).
create or replace function private.ia_next_step(_units integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s jsonb := private.ia_cfg()->'scale'; _u int := coalesce(_units, 0); _now numeric := private.ia_pct(_units); _c int;
begin
  if _now >= (_s->>'max_pct')::numeric then return null; end if;
  for _c in select x from (
      select coalesce((_s->>'low_units')::int, 0) x
      union all select (_s->>'from_units')::int + k * (_s->>'step_units')::int from generate_series(0, 200) k) c
    where x > _u order by x loop
    if private.ia_pct(_c) > _now then return jsonb_build_object('units', _c, 'needed', _c - _u, 'pct', private.ia_pct(_c)); end if;
  end loop;
  return null;
end $$;

-- ---------------------------------------------------------------- lines keep the rate they were paid at
alter table public.ia_commission_lines add column if not exists rate_pct numeric;
alter table public.ia_commission_lines add column if not exists pay_kobo bigint;
alter table public.ia_commission_lines add column if not exists payment_id uuid references public.payments(id) on delete set null;
alter table public.ia_commission_lines drop constraint if exists ia_commission_lines_kind_check;
alter table public.ia_commission_lines add constraint ia_commission_lines_kind_check check (kind in ('order', 'adjustment', 'carry', 'subscription'));
create unique index if not exists ia_commission_lines_one_sub on public.ia_commission_lines (payment_id) where kind = 'subscription';

-- Orders paid off in a cycle for an agent, with the client phase: factor 1 (first 3 months) or 0.5 (months 4–12),
-- and legacy = paid before the new rules (fixed old rate).
drop function if exists private.ia_period_orders(uuid, date, date);
create or replace function private.ia_period_orders(_agent uuid, _from date, _to date)
returns table (order_id uuid, order_no bigint, customer_id uuid, client text, paid_on date, units integer, paid_kobo bigint,
               linked_at timestamptz, factor numeric, legacy boolean)
language sql stable security definer set search_path = ''
as $$
  select x.order_id, x.order_no, x.customer_id, c.full_name, x.paid_on, x.units, private.ia_order_value(x.order_id), a.set_at,
         case when o.created_at < a.set_at + make_interval(months => coalesce((private.ia_cfg()->>'full_months')::int, 3)) then 1::numeric
              else coalesce((private.ia_cfg()->>'half_factor')::numeric, 0.5) end,
         x.paid_on < coalesce((private.ia_cfg()->>'rules_from')::date, '2026-12-20')
    from private.xa_paid_orders(_agent, _from, _to) x
    join public.orders o on o.id = x.order_id
    join public.client_attributions a on a.customer_id = x.customer_id and a.agent_id = _agent
    left join public.profiles c on c.id = x.customer_id
   where not exists (select 1 from public.ia_commission_lines l where l.order_id = x.order_id and l.kind = 'order')
$$;

-- Subscription payments from the agent's clients (new rules only).
create or replace function private.ia_period_subs(_agent uuid, _from date, _to date)
returns table (payment_id uuid, customer_id uuid, client text, paid_on date, amount_kobo bigint, rate_pct numeric)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.customer_id, c.full_name, (p.paid_at at time zone 'Africa/Lagos')::date, p.amount_kobo,
         case when p.paid_at < coalesce(s.started_at, s.created_at) + make_interval(months => coalesce((private.ia_cfg()->>'sub_first_months')::int, 2))
              then coalesce((private.ia_cfg()->>'sub_first_pct')::numeric, 30) else coalesce((private.ia_cfg()->>'sub_later_pct')::numeric, 10) end
    from public.payments p
    join public.subscription_invoices i on i.id = p.invoice_id
    join public.subscriptions s on s.id = i.subscription_id
    join public.client_attributions a on a.customer_id = p.customer_id and a.agent_id = _agent
    left join public.profiles c on c.id = p.customer_id
   where p.purpose = 'subscription' and p.kind = 'payment' and p.status = 'success'
     and (p.paid_at at time zone 'Africa/Lagos')::date between _from and _to
     and (p.paid_at at time zone 'Africa/Lagos')::date >= coalesce((private.ia_cfg()->>'rules_from')::date, '2026-12-20')
     and p.paid_at >= a.set_at and p.paid_at < a.set_at + make_interval(months => coalesce((private.xa_cfg()->>'link_months')::int, 12))
     and not exists (select 1 from public.ia_commission_lines l where l.payment_id = p.id and l.kind = 'subscription')
$$;

-- Corrections waiting: counted orders whose paid amount changed, at the rate the order was paid at.
drop function if exists private.ia_pending_adjustments(uuid);
create or replace function private.ia_pending_adjustments(_agent uuid)
returns table (order_id uuid, order_no bigint, client text, counted_in date, diff_kobo bigint, rate_pct numeric)
language sql stable security definer set search_path = ''
as $$
  select l.order_id, o.order_no, c.full_name, min(l.period_start) filter (where l.kind = 'order'),
         private.ia_order_value(l.order_id) - sum(l.paid_kobo),
         coalesce(max(l.rate_pct) filter (where l.kind = 'order'), (private.ia_cfg()->>'legacy_pct')::numeric)
    from public.ia_commission_lines l
    join public.orders o on o.id = l.order_id
    left join public.profiles c on c.id = o.customer_id
   where l.user_id = _agent and l.order_id is not null and l.kind in ('order', 'adjustment')
   group by l.order_id, o.order_no, c.full_name
  having private.ia_order_value(l.order_id) - sum(l.paid_kobo) <> 0
$$;

-- Everything an agent has earned in a cycle so far (or at close).
create or replace function private.ia_calc(_agent uuid, _s date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _p public.inhouse_agent_plans; _from date; _units int; _paid bigint; _n int; _pct numeric;
        _legacy numeric := coalesce((private.ia_cfg()->>'legacy_pct')::numeric, 30); _eo numeric; _sp bigint; _se numeric; _ad bigint; _ae numeric; _carry bigint;
begin
  select * into _p from public.inhouse_agent_plans where user_id = _agent;
  _from := greatest(_s, coalesce(_p.first_period, _s));
  select coalesce(sum(units), 0), coalesce(sum(paid_kobo), 0), count(*) into _units, _paid, _n from private.ia_period_orders(_agent, _from, _e);
  _pct := private.ia_pct(_units);
  select coalesce(sum(paid_kobo * case when legacy then _legacy else _pct * factor end / 100), 0) into _eo from private.ia_period_orders(_agent, _from, _e);
  select coalesce(sum(amount_kobo), 0), coalesce(sum(amount_kobo * rate_pct / 100), 0) into _sp, _se from private.ia_period_subs(_agent, _from, _e);
  select coalesce(sum(diff_kobo), 0), coalesce(sum(diff_kobo * rate_pct / 100), 0) into _ad, _ae from private.ia_pending_adjustments(_agent);
  select coalesce(sum(pay_kobo), 0) into _carry from public.ia_commission_lines where user_id = _agent and period_start = _s and kind = 'carry';
  return jsonb_build_object('units', _units, 'paid_kobo', _paid, 'orders', _n, 'pct', _pct,
    'orders_earned_kobo', round(_eo)::bigint, 'subs_paid_kobo', _sp, 'subs_earned_kobo', round(_se)::bigint,
    'adjust_kobo', _ad, 'adjust_earned_kobo', round(_ae)::bigint, 'carry_kobo', _carry,
    'earned_kobo', greatest(0, round(_eo + _se + _ae) + _carry)::bigint);
end $$;

-- ---------------------------------------------------------------- agent: my commission
create or replace function public.ia_me() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _s date := private.ia_current_period(); _e date; _from date; _c jsonb; _today date := private.today_lagos();
        _days int; _gone int; _pu int; _ppct numeric; _proj numeric; _legacy numeric := coalesce((private.ia_cfg()->>'legacy_pct')::numeric, 30);
        _full int := coalesce((private.ia_cfg()->>'full_months')::int, 3); _link int := coalesce((private.xa_cfg()->>'link_months')::int, 12);
begin
  select * into _p from public.inhouse_agent_plans where user_id = auth.uid();
  if not found or not _p.active then return null; end if;
  _e := private.ia_period_end(_s); _from := greatest(_s, _p.first_period);
  _c := private.ia_calc(_p.user_id, _s);
  _days := _e - _s + 1; _gone := greatest(1, least(_days, _today - _s + 1));
  _pu := round((_c->>'units')::numeric * _days / _gone)::int; _ppct := private.ia_pct(_pu);
  -- Projection: today's orders and subscription earnings at the pace so far, at the rate the projected volume reaches.
  _proj := (select coalesce(sum(paid_kobo * case when legacy then _legacy else factor * _ppct end / 100), 0) from private.ia_period_orders(_p.user_id, _from, _e))
           * _days / _gone + (_c->>'subs_earned_kobo')::numeric * _days / _gone + (_c->>'adjust_earned_kobo')::numeric + (_c->>'carry_kobo')::numeric;
  return _c || jsonb_build_object(
    'scale', private.ia_cfg()->'scale', 'rules', private.ia_cfg() - 'notify_admin' - 'scale', 'first_period', _p.first_period,
    'period', jsonb_build_object('start', _s, 'end', _e, 'days', _days, 'days_gone', _gone, 'days_left', greatest(0, _e - _today), 'started', _today >= _s),
    'next_step', private.ia_next_step((_c->>'units')::int),
    'projection', jsonb_build_object('units', _pu, 'pct', _ppct, 'earned_kobo', greatest(0, round(_proj))::bigint),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('order_no', x.order_no, 'client', x.client, 'paid_on', x.paid_on, 'units', x.units, 'paid_kobo', x.paid_kobo,
          'rate_pct', case when x.legacy then _legacy else round((_c->>'pct')::numeric * x.factor, 2) end,
          'earned_kobo', round(x.paid_kobo * case when x.legacy then _legacy else (_c->>'pct')::numeric * x.factor end / 100)::bigint,
          'phase', case when x.legacy then 'old' when x.factor = 1 then 'full' else 'half' end) order by x.paid_on desc, x.order_no desc)
        from private.ia_period_orders(_p.user_id, _from, _e) x), '[]'::jsonb),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('client', y.client, 'paid_on', y.paid_on, 'amount_kobo', y.amount_kobo, 'rate_pct', y.rate_pct,
          'earned_kobo', round(y.amount_kobo * y.rate_pct / 100)::bigint) order by y.paid_on desc)
        from private.ia_period_subs(_p.user_id, _from, _e) y), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('order_no', a.order_no, 'client', a.client, 'counted_in', a.counted_in, 'diff_kobo', a.diff_kobo,
          'rate_pct', a.rate_pct, 'earned_kobo', round(a.diff_kobo * a.rate_pct / 100)::bigint))
        from private.ia_pending_adjustments(_p.user_id) a), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('name', c.full_name, 'since', a.set_at,
          'full_until', (a.set_at + make_interval(months => _full))::date, 'ends_on', (a.set_at + make_interval(months => _link))::date,
          'phase', case when now() < a.set_at + make_interval(months => _full) then 'full' when now() < a.set_at + make_interval(months => _link) then 'half' else 'ended' end,
          'paid_kobo', (select coalesce(sum(x.paid_kobo), 0) from private.ia_period_orders(_p.user_id, _from, _e) x where x.customer_id = a.customer_id)
                       + (select coalesce(sum(y.amount_kobo), 0) from private.ia_period_subs(_p.user_id, _from, _e) y where y.customer_id = a.customer_id),
          'earned_kobo', (select coalesce(round(sum(x.paid_kobo * case when x.legacy then _legacy else (_c->>'pct')::numeric * x.factor end / 100)), 0) from private.ia_period_orders(_p.user_id, _from, _e) x where x.customer_id = a.customer_id)
                       + (select coalesce(round(sum(y.amount_kobo * y.rate_pct / 100)), 0) from private.ia_period_subs(_p.user_id, _from, _e) y where y.customer_id = a.customer_id),
          'owed_kobo', (select coalesce(sum(private.order_amount_due(o)), 0) from public.orders o
                         where o.customer_id = a.customer_id and o.created_at >= a.set_at and o.status <> 'cancelled' and o.items_total_kobo > 0),
          'orders', (select count(*) from public.orders o where o.customer_id = a.customer_id and o.created_at >= a.set_at and o.status <> 'cancelled'),
          'subscribed', exists (select 1 from public.subscriptions s where s.customer_id = a.customer_id and s.status = 'active'))
          order by a.set_at desc)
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

-- ---------------------------------------------------------------- close a cycle
create or replace function private.ia_close_period(_start date) returns integer
language plpgsql security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _e date := private.ia_period_end(_start); _units int; _paid bigint; _n int; _adj bigint; _pct numeric;
        _pay bigint; _done int := 0; _name text; _next date := (_start + interval '1 month')::date; _first date; _subs bigint;
        _legacy numeric := coalesce((private.ia_cfg()->>'legacy_pct')::numeric, 30);
begin
  if _start <> private.ia_period_start(_start) then raise exception 'not_a_period_start' using errcode = 'P0001'; end if;
  if _e >= private.today_lagos() then raise exception 'period_not_over' using errcode = 'P0001'; end if;
  for _p in select * from public.inhouse_agent_plans pl where pl.active and pl.first_period <= _e
             and not exists (select 1 from public.inhouse_agent_periods x where x.user_id = pl.user_id and x.period_start = _start) for update
  loop
    _first := greatest(_start, _p.first_period);
    select coalesce(sum(units), 0) into _units from private.ia_period_orders(_p.user_id, _first, _e);
    _pct := private.ia_pct(_units);
    insert into public.ia_commission_lines (user_id, period_start, kind, order_id, units, paid_kobo, rate_pct, pay_kobo)
    select _p.user_id, _start, 'order', x.order_id, x.units, x.paid_kobo, r.rate, round(x.paid_kobo * r.rate / 100)::bigint
      from private.ia_period_orders(_p.user_id, _first, _e) x
      cross join lateral (select case when x.legacy then _legacy else round(_pct * x.factor, 4) end rate) r;
    insert into public.ia_commission_lines (user_id, period_start, kind, payment_id, paid_kobo, rate_pct, pay_kobo, note)
    select _p.user_id, _start, 'subscription', y.payment_id, y.amount_kobo, y.rate_pct, round(y.amount_kobo * y.rate_pct / 100)::bigint,
           'Subscription payment from ' || coalesce(y.client, 'client') || ' (' || y.rate_pct || '%)'
      from private.ia_period_subs(_p.user_id, _first, _e) y;
    insert into public.ia_commission_lines (user_id, period_start, kind, order_id, units, paid_kobo, rate_pct, pay_kobo, note)
    select _p.user_id, _start, 'adjustment', a.order_id, 0, a.diff_kobo, a.rate_pct, round(a.diff_kobo * a.rate_pct / 100)::bigint,
           'Order #' || a.order_no || ' (counted ' || to_char(a.counted_in, 'FMDD Mon') || '): payment ' || case when a.diff_kobo > 0 then 'increased' else 'reduced' end || ' by ' || private.naira(abs(a.diff_kobo))
      from private.ia_pending_adjustments(_p.user_id) a;
    select coalesce(sum(units) filter (where kind = 'order'), 0), coalesce(sum(paid_kobo) filter (where kind = 'order'), 0),
           count(*) filter (where kind = 'order'), coalesce(sum(paid_kobo) filter (where kind = 'adjustment'), 0),
           coalesce(sum(paid_kobo) filter (where kind = 'subscription'), 0), coalesce(sum(pay_kobo), 0)
      into _units, _paid, _n, _adj, _subs, _pay from public.ia_commission_lines where user_id = _p.user_id and period_start = _start;
    if _pay < 0 then
      insert into public.ia_commission_lines (user_id, period_start, kind, paid_kobo, rate_pct, pay_kobo, note)
      values (_p.user_id, _next, 'carry', 0, null, _pay, 'Carried from ' || to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ' (corrections larger than that cycle''s commission)');
      _pay := 0;
    end if;
    insert into public.inhouse_agent_periods (user_id, period_start, period_end, target_units, units, revenue_kobo, adjust_kobo, orders, hit, pct, pay_kobo, status)
    values (_p.user_id, _start, _e, (private.ia_cfg()->'scale'->>'from_units')::int, _units, _paid + _subs, _adj, _n,
            _units >= (private.ia_cfg()->'scale'->>'from_units')::int, _pct, _pay, case when _pay > 0 then 'due' else 'none' end);
    select full_name into _name from public.profiles where id = _p.user_id;
    if _pay > 0 then
      perform private.ia_notify_admin('Marketing agent commission due: ' || coalesce(_name, 'agent') || ' · ' || private.naira(_pay),
        jsonb_build_array(to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ': ' || coalesce(_name, 'agent') || '''s clients paid for ' || _units || ' clothes (' || private.naira(_paid) || ')'
            || case when _subs > 0 then ' and ' || private.naira(_subs) || ' in subscriptions' else '' end || '.',
          'Volume rate ' || _pct || '% (half for clients older than 3 months). Commission: ' || private.naira(_pay) || '.',
          'Pay to: ' || coalesce((select bank_name || ' · ' || bank_account_number || ' · ' || bank_account_name from public.staff_profiles where user_id = _p.user_id), 'bank details missing in staff profile'),
          'After paying, mark it paid in Profit and salaries or Marketing agent pay.'), 'ia-due-' || _p.user_id || '-' || _start);
    end if;
    perform private.ia_email(_p.user_id, 'Your commission for ' || to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon') || ': ' || private.naira(_pay),
      jsonb_build_array('Your clients paid for ' || _units || ' clothes this cycle (' || private.naira(_paid) || ')' || case when _subs > 0 then ', plus ' || private.naira(_subs) || ' in subscriptions' else '' end || '.',
        'That puts you on ' || _pct || '% (half that for clients you have had for more than 3 months). Your commission is ' || private.naira(_pay) || '.',
        case when _adj <> 0 then 'This includes corrections to earlier payments. Open the app to see each one.' else '' end,
        case when _pay > 0 then 'The super admin will pay it and you will get a confirmation.' else '' end),
      'ia-month-' || _p.user_id || '-' || _start);
    _done := _done + 1;
  end loop;
  return _done;
end $$;

-- ---------------------------------------------------------------- admin and company figures use the same calculation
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
          'units', (c->>'units')::int, 'paid_kobo', (c->>'paid_kobo')::bigint + (c->>'subs_paid_kobo')::bigint, 'pct', (c->>'pct')::numeric,
          'adjust_kobo', (c->>'adjust_kobo')::bigint, 'earned_kobo', (c->>'earned_kobo')::bigint) r
        from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
        left join public.staff_pay sp on sp.user_id = p.id
        cross join lateral (select private.ia_calc(p.id, _s) c) z
       where pl.active and coalesce(p.status, 'active') = 'active') a), '[]'::jsonb),
    'due', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', p.full_name, 'period_start', x.period_start, 'period_end', x.period_end,
        'units', x.units, 'pct', x.pct, 'revenue_kobo', x.revenue_kobo, 'adjust_kobo', x.adjust_kobo, 'pay_kobo', x.pay_kobo, 'status', x.status,
        'paid_at', x.paid_at, 'reference', x.reference,
        'bank', (select sp2.bank_name || ' · ' || sp2.bank_account_number || ' · ' || sp2.bank_account_name from public.staff_profiles sp2 where sp2.user_id = x.user_id))
        order by (x.status = 'due') desc, x.period_start desc)
      from public.inhouse_agent_periods x join public.profiles p on p.id = x.user_id where x.status in ('due', 'paid', 'cancelled')), '[]'::jsonb));
end $$;

create or replace function private.cc_commission(_s date) returns bigint
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _t bigint := 0;
begin
  if exists (select 1 from public.inhouse_agent_periods where period_start = _s) then
    _t := coalesce((select sum(pay_kobo) from public.inhouse_agent_periods where period_start = _s and status <> 'cancelled'), 0);
  else
    _t := coalesce((select sum((private.ia_calc(pl.user_id, _s)->>'earned_kobo')::bigint) from public.inhouse_agent_plans pl where pl.active and pl.first_period <= _e), 0);
  end if;
  _t := _t + coalesce((select sum(amount_kobo) from public.external_agent_ledger
                        where kind in ('weekly_pay', 'referral_bonus', 'adjustment')
                          and (created_at at time zone 'Africa/Lagos')::date between _s and _e), 0);
  return _t;
end $$;

create or replace function public.ia_send_reminders() returns integer
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_current_period(); _e date := private.ia_period_end(private.ia_current_period()); _left int; _p public.inhouse_agent_plans;
        _c jsonb; _step jsonb; _n int := 0;
begin
  _left := _e - private.today_lagos();
  if _left < 0 or _left > 2 or private.today_lagos() < _s then return 0; end if;
  for _p in select * from public.inhouse_agent_plans where active and first_period <= _e loop
    _c := private.ia_calc(_p.user_id, _s); _step := private.ia_next_step((_c->>'units')::int);
    perform private.ia_email(_p.user_id,
      (_c->>'units') || ' clothes · ' || (_c->>'pct') || '% · ' || (_left + 1) || ' day' || case when _left = 0 then '' else 's' end || ' left',
      jsonb_build_array('Your clients have paid for ' || (_c->>'units') || ' clothes this cycle, which ends on ' || to_char(_e, 'FMDD Mon') || '. Commission so far: ' || private.naira((_c->>'earned_kobo')::bigint) || '.',
        case when _step is null then 'You are on the top rate.' else (_step->>'needed') || ' more clothes takes you to ' || (_step->>'pct') || '%.' end,
        'New clients earn you the full rate for their first 3 months. Call clients whose clothes are ready but unpaid: they count once they pay.'),
      'ia-remind-' || _p.user_id || '-' || private.today_lagos());
    _n := _n + 1;
  end loop;
  return _n;
end $$;

-- ---------------------------------------------------------------- pay terms: commission agents accept v2026-12-20, salaried staff v2026-12-14
create or replace function private.pay_terms_required(_u uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case when 'commission' = any(private.pay_terms_kinds(_u)) then private.cc_cfg()->>'terms_version'
              else coalesce(private.cc_cfg()->>'salary_terms_version', private.cc_cfg()->>'terms_version') end
$$;

create or replace function public.my_pay_terms() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _req text := private.pay_terms_required(auth.uid()); _a public.pay_terms_acceptances; _r record;
begin
  if _u is null or not private.is_staff() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _a from public.pay_terms_acceptances where user_id = _u and version >= _req order by version desc limit 1;
  select * into _r from public.staff_pay where user_id = _u;
  return jsonb_build_object('version', private.cc_cfg()->>'terms_version', 'kinds', to_jsonb(private.pay_terms_kinds(_u)), 'accepted_at', _a.accepted_at,
    'needed', cardinality(private.pay_terms_kinds(_u)) > 0 and _a.user_id is null,
    'salary_kobo', case when _r.active then _r.base_salary_kobo end, 'savings_pct', coalesce(_r.savings_pct, 10),
    'loss_pct', coalesce((private.cc_cfg()->>'loss_pct')::int, 50),
    'rent_day_kobo', (private.cc_figures(private.cc_current())->>'rent_per_day_kobo')::bigint,
    'scale', private.ia_cfg()->'scale', 'rules', private.ia_cfg() - 'notify_admin' - 'scale');
end $$;

create or replace function public.my_staff_state() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _sp public.staff_profiles; _pay public.staff_pay;
begin
  if _u is null or not private.is_staff() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _sp from public.staff_profiles where user_id = _u;
  select * into _pay from public.staff_pay where user_id = _u;
  return jsonb_build_object('onboarding_status', coalesce(_sp.onboarding_status, 'incomplete'), 'review_note', _sp.review_note,
    'must_change_password', coalesce(_sp.must_change_password, false),
    'job_title', _pay.job_title, 'salary_kobo', case when _pay.active then _pay.base_salary_kobo end,
    'terms_needed', cardinality(private.pay_terms_kinds(_u)) > 0
                    and not exists (select 1 from public.pay_terms_acceptances a where a.user_id = _u and a.version >= private.pay_terms_required(_u)),
    'profile', to_jsonb(_sp) - 'user_id' - 'initial_pw_hash' - 'verified_by' - 'created_at' - 'updated_at');
end $$;

-- ---------------------------------------------------------------- pay later: record what the client actually paid
drop function if exists public.confirm_order_payment(uuid, text, uuid, text);
create or replace function public.confirm_order_payment(_order uuid, _mode text, _money_point uuid, _note text,
                                                        _paid_kobo bigint default null, _reason text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _o public.orders; _items bigint; _fare bigint := 0; _ref text; _n text := nullif(trim(coalesce(_note, '')), ''); _total bigint; _pay bigint; _short bigint := 0;
        _who text; _client text;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _o from public.orders where id = _order for update;
  if not found or _o.pay_later_at is null then raise exception 'order_not_found' using errcode = 'P0001'; end if;
  if _o.status = 'cancelled' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _mode not in ('cash', 'transfer', 'pos') then raise exception 'invalid_step' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.money_points where id = _money_point and active and kind <> 'online') then raise exception 'money_point_required' using errcode = 'P0001'; end if;
  if _mode <> 'cash' and (_n is null or length(_n) < 3) then raise exception 'note_required' using errcode = 'P0001'; end if;
  _items := greatest(0, private.items_due(_order));
  if _o.quick_order and coalesce(_o.delivery_fare_kobo, 0) > 0
     and not exists (select 1 from public.payments p where p.order_id = _order and p.purpose = 'delivery_fare' and p.kind = 'payment' and p.status = 'success') then
    _fare := _o.delivery_fare_kobo;
  end if;
  _total := _items + _fare;
  if _total <= 0 then raise exception 'nothing_to_pay' using errcode = 'P0001'; end if;
  _pay := _items;
  -- _paid_kobo is the total the client handed over (bill + any delivery fare). The fare must be covered; any shortfall is on the clothes.
  if _paid_kobo is not null and _paid_kobo <> _total then
    if _paid_kobo < _fare or _paid_kobo > _total then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
    _paid_kobo := _paid_kobo - _fare;
    if _reason is null or _reason not in ('refused_price', 'damaged_or_stained', 'missing_item', 'late', 'agreed_discount', 'other') then raise exception 'reason_required' using errcode = 'P0001'; end if;
    if _n is null or length(_n) < 5 then raise exception 'note_required' using errcode = 'P0001'; end if;
    _pay := _paid_kobo; _short := _items - _paid_kobo;
    insert into public.order_short_payments (order_id, due_kobo, paid_kobo, shortfall_kobo, reason, note, flagged_by)
    values (_order, _items, _paid_kobo, _short, _reason, left(_n, 500), auth.uid());
    update public.orders set shortfall_kobo = shortfall_kobo + _short where id = _order;
  end if;
  _ref := 'PL-' || _o.order_no || '-' || encode(extensions.gen_random_bytes(4), 'hex');
  if _pay > 0 then
    insert into public.payments (order_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by, paid_at)
    values (_order, _o.customer_id, 'items', 'payment', _mode, _pay, _ref, 'success', _money_point,
            left(case when _short > 0 then 'Short payment. ' else '' end || coalesce(_n, ''), 200), auth.uid(), now());
  end if;
  if _fare > 0 then
    update public.payments set status = 'failed' where order_id = _order and purpose = 'delivery_fare' and kind = 'payment' and status = 'pending';
    insert into public.payments (order_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by, paid_at)
    values (_order, _o.customer_id, 'delivery_fare', 'payment', _mode, _fare, _ref || '-D', 'success', _money_point, _n, auth.uid(), now());
  end if;
  update public.orders set paid_confirmed_at = now(), paid_confirmed_by = auth.uid(),
         payment_claim = case when payment_claim is null then null else payment_claim || jsonb_build_object('confirmed_at', now(), 'confirmed_by', auth.uid()) end
   where id = _order;
  insert into public.order_events (order_id, actor_id, event, detail)
  values (_order, auth.uid(), 'pay_later_paid', jsonb_build_object('amount_kobo', _pay + _fare, 'mode', _mode, 'reference', _ref, 'shortfall_kobo', _short));
  if _short > 0 then
    select full_name into _who from public.profiles where id = auth.uid();
    select full_name into _client from public.profiles where id = _o.customer_id;
    perform private.xa_notify('notify_admin', 'Short payment on order #' || _o.order_no || ': ' || private.naira(_short) || ' not paid',
      jsonb_build_array(coalesce(_client, 'A client') || ' should have paid ' || private.naira(_items) || ' but paid ' || private.naira(_pay) || '.',
        'Reason: ' || replace(_reason, '_', ' ') || '. ' || coalesce(_n, ''), 'Recorded by ' || coalesce(_who, 'staff') || ' when marking a pay-later order paid.'),
      'short-pl-' || _order || '-' || extract(epoch from now())::bigint);
  end if;
  if _o.quick_order and _o.pickup_agent_id is not null then
    insert into public.user_notifications (user_id, title, body, kind, order_id)
    values (_o.pickup_agent_id, 'Quick order #' || _o.order_no || ' is paid', 'The office confirmed the customer''s payment.', 'job', _order);
  end if;
  if _o.status = 'count_confirmed' and _o.source = 'walk_in' then
    update public.orders set status = 'received' where id = _order and status = 'count_confirmed';
  end if;
  return jsonb_build_object('reference', _ref, 'amount_kobo', _pay + _fare, 'shortfall_kobo', _short);
end $$;

-- ---------------------------------------------------------------- grants
do $$
declare f text;
begin
  foreach f in array array['private.ia_pct(integer)', 'private.ia_next_step(integer)', 'private.ia_period_orders(uuid, date, date)',
    'private.ia_period_subs(uuid, date, date)', 'private.ia_pending_adjustments(uuid)', 'private.ia_calc(uuid, date)', 'private.ia_close_period(date)',
    'private.cc_commission(date)', 'private.pay_terms_required(uuid)']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  foreach f in array array['public.ia_me()', 'public.admin_ia_overview()', 'public.my_pay_terms()', 'public.my_staff_state()',
    'public.confirm_order_payment(uuid, text, uuid, text, bigint, text)']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
  execute 'revoke all on function public.ia_send_reminders() from public, anon, authenticated';
end $$;
