-- Owner, 14 Dec 2026: one salary per person, full in a profit cycle and half in a loss cycle, and open books for staff.
--   * The business cycle runs from the 10th to the 9th (same as rent and marketing agent commission). First: 10 Dec 2026.
--   * Each cycle starts in the red by the rent (₦150,000) and the full salary bill. Revenue closes the gap.
--     Commission earned by marketing agents and every approved expense count as costs.
--   * At close: profit (or break-even) = everyone gets 100% of salary; loss = 50%. Staff are emailed the result and their pay.
--   * Closing locks the cycle: no expense dated in it can be added, approved or cancelled afterwards.
--   * "Mark salaries paid" records savings (each person's rate, minimum 10%, taken from what they actually receive),
--     books the Salaries expense and emails each person.
--   * Early warning on the 20th if the cycle is heading for a loss. Reminder to the super admin to close from the 10th.
--   * Salaried staff (not pure marketing agents) see the company board; the super admin sees the same in the overview.
--   * Suggestion box for all staff. Pay terms that every staff member accepts (salary terms and/or commission terms).
--   * Old two-salary system (basic + target-met), monthly profit target, start-up unlock and weekly team bonus are retired.
--   * Dismissed staff come off salary automatically.

insert into public.settings (key, value) values ('company_cycle', jsonb_build_object(
  'first_cycle', '2026-12-10', 'loss_pct', 50, 'warn_day', 20, 'terms_version', '2026-12-14',
  'notify_admin', jsonb_build_array('01laundrypoint@gmail.com')))
on conflict (key) do nothing;

-- Salaries are no longer booked automatically on payday: the super admin marks each cycle's salaries paid.
update public.settings set value = jsonb_set(value, '{salaries,enabled}', 'false'::jsonb) where key = 'scheduled_costs';

create or replace function private.cc_cfg() returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce((select value from public.settings where key = 'company_cycle'), '{}'::jsonb) $$;

-- Rent for one cycle (₦1,800,000 over 12 months = ₦150,000).
create or replace function private.cc_rent() returns bigint language sql stable security definer set search_path = ''
as $$ select coalesce((select (value->'rent'->>'total_kobo')::bigint / nullif((value->'rent'->>'months')::int, 0) from public.settings where key = 'scheduled_costs'), 0) $$;

create or replace function private.cc_current() returns date language sql stable security definer set search_path = ''
as $$ select greatest(private.ia_period_start(private.today_lagos()), (private.cc_cfg()->>'first_cycle')::date) $$;

-- Who is on salary: active staff_pay, active account, at least one role other than marketing agent.
create or replace function private.salary_roster()
returns table (user_id uuid, name text, job_title text, full_kobo bigint, savings_pct smallint)
language sql stable security definer set search_path = ''
as $$
  select sp.user_id, p.full_name, sp.job_title, sp.base_salary_kobo, sp.savings_pct
    from public.staff_pay sp join public.profiles p on p.id = sp.user_id
   where sp.active and coalesce(sp.base_salary_kobo, 0) > 0 and p.status = 'active'
     and exists (select 1 from public.user_roles r where r.user_id = sp.user_id and r.role not in ('delivery_agent', 'commission_agent'))
$$;

create table if not exists public.company_cycles (
  cycle_start date primary key,
  cycle_end date not null,
  revenue_kobo bigint not null,
  rent_kobo bigint not null,
  salary_full_kobo bigint not null,
  commission_kobo bigint not null,
  expenses_kobo bigint not null,
  profit_kobo bigint not null,
  result text not null check (result in ('profit', 'loss')),
  salary_pct smallint not null check (salary_pct between 0 and 100),
  salary_due_kobo bigint not null,
  headcount integer not null,
  clothes integer not null default 0,
  closed_at timestamptz not null default now(),
  closed_by uuid references public.profiles(id) on delete set null,
  salaries_paid_at timestamptz,
  salaries_paid_by uuid references public.profiles(id) on delete set null,
  reference text check (reference is null or length(reference) <= 120)
);
create table if not exists public.company_cycle_salaries (
  cycle_start date not null references public.company_cycles(cycle_start) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  job_title text,
  full_kobo bigint not null,
  pct smallint not null,
  due_kobo bigint not null,
  savings_pct smallint not null,
  savings_kobo bigint not null,
  take_home_kobo bigint not null,
  primary key (cycle_start, user_id)
);
create table if not exists public.cycle_warnings (cycle_start date primary key, sent_at timestamptz not null default now(), projected_kobo bigint not null);

create table if not exists public.staff_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(btrim(body)) between 3 and 2000),
  anonymous boolean not null default false,
  status text not null default 'new' check (status in ('new', 'read', 'done')),
  reply text check (reply is null or length(reply) <= 2000),
  replied_by uuid references public.profiles(id) on delete set null,
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists staff_suggestions_user on public.staff_suggestions (user_id, created_at desc);

create table if not exists public.pay_terms_acceptances (
  user_id uuid not null references public.profiles(id) on delete cascade,
  version text not null,
  kinds text[] not null,
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);

do $$
declare t text;
begin
  foreach t in array array['company_cycles', 'company_cycle_salaries', 'cycle_warnings', 'staff_suggestions', 'pay_terms_acceptances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;
drop policy if exists company_cycles_read on public.company_cycles;
create policy company_cycles_read on public.company_cycles for select to authenticated using ((select private.is_super_admin()));
drop policy if exists company_cycle_salaries_read on public.company_cycle_salaries;
create policy company_cycle_salaries_read on public.company_cycle_salaries for select to authenticated using (user_id = (select auth.uid()) or (select private.is_super_admin()));
drop policy if exists staff_suggestions_read on public.staff_suggestions;
create policy staff_suggestions_read on public.staff_suggestions for select to authenticated using (user_id = (select auth.uid()) or (select private.is_super_admin()));
drop policy if exists pay_terms_read on public.pay_terms_acceptances;
create policy pay_terms_read on public.pay_terms_acceptances for select to authenticated using (user_id = (select auth.uid()) or (select private.is_super_admin()));

-- ---------------------------------------------------------------- figures for one cycle
-- Clothes and value of orders paid off in a date range (all clients), for the average earned per item.
create or replace function private.cc_paid_items(_from date, _to date, out units bigint, out value_kobo bigint)
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(x.units), 0)::bigint, coalesce(sum(x.value), 0)::bigint from (
    select (select sum(oi.qty * coalesce(i.units, 1)) from public.order_items oi left join public.items i on i.id = oi.item_id
             where oi.order_id = o.id and oi.removed_at is null) units,
           greatest(0, o.items_total_kobo - o.discount_kobo - o.shortfall_kobo) value,
           (select (max(p.paid_at) at time zone 'Africa/Lagos')::date from public.payments p
             where p.order_id = o.id and p.purpose = 'items' and p.kind = 'payment' and p.status = 'success') paid_on
      from public.orders o where o.status <> 'cancelled' and o.items_total_kobo > 0 and private.items_due(o.id) <= 0) x
   where x.paid_on between _from and _to
$$;

-- Marketing agent commission for a cycle: closed amounts if the cycle has been worked out, otherwise earned so far.
create or replace function private.cc_commission(_s date) returns bigint
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _t bigint := 0; _p public.inhouse_agent_plans; _u int; _paid bigint; _adj bigint;
begin
  if exists (select 1 from public.inhouse_agent_periods where period_start = _s) then
    return coalesce((select sum(pay_kobo) from public.inhouse_agent_periods where period_start = _s and status <> 'cancelled'), 0);
  end if;
  for _p in select * from public.inhouse_agent_plans where active and first_period <= _e loop
    select coalesce(sum(units), 0), coalesce(sum(paid_kobo), 0) into _u, _paid from private.ia_period_orders(_p.user_id, greatest(_s, _p.first_period), _e);
    select coalesce(sum(diff_kobo), 0) into _adj from private.ia_pending_adjustments(_p.user_id);
    _t := _t + greatest(0, round((_paid + _adj) * private.ia_pct(_u) / 100))::bigint;
  end loop;
  return _t;
end $$;

create or replace function private.cc_figures(_s date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _today date := private.today_lagos(); _days int; _gone int; _to date;
        _rev bigint; _rent bigint := private.cc_rent(); _sal bigint; _hc int; _com bigint; _exp bigint; _costs bigint; _profit bigint;
        _units bigint; _val bigint; _wu bigint; _wv bigint; _avg numeric; _net numeric; _need int; _prev numeric; _pcom numeric; _pprofit bigint;
        _c public.company_cycles; _rentcat uuid := (select id from public.expense_categories where name = 'Rent');
        _salcat uuid := (select id from public.expense_categories where name = 'Salaries');
begin
  _days := _e - _s + 1;
  _gone := greatest(0, least(_days, _today - _s + 1));
  _to := least(_e, _today);
  select * into _c from public.company_cycles where cycle_start = _s;
  select coalesce(sum(gross_kobo - refunded_kobo), 0) into _rev from public.daily_sales_summary where day between _s and _e;
  if _c.cycle_start is not null then
    _sal := _c.salary_full_kobo; _hc := _c.headcount; _com := _c.commission_kobo; _rent := _c.rent_kobo;
  else
    select coalesce(sum(full_kobo), 0), count(*) into _sal, _hc from private.salary_roster();
    _com := private.cc_commission(_s);
  end if;
  select coalesce(sum(amount_kobo), 0) into _exp from public.expenses
   where status = 'approved' and spent_on between _s and _e
     and category_id is distinct from _rentcat and category_id is distinct from _salcat and coalesce(source_key, '') not like 'ia-pay-%';
  _costs := _rent + _sal + _com + _exp;
  _profit := _rev - _costs;
  select units, value_kobo into _units, _val from private.cc_paid_items(_s, _e);
  -- Average earned per item: this cycle's paid orders, or the last 60 days when the cycle has too few yet.
  if _units >= 30 then _avg := _val::numeric / _units;
  else select units, value_kobo into _wu, _wv from private.cc_paid_items(_today - 60, _today); _avg := case when _wu > 0 then _wv::numeric / _wu end; end if;
  _net := case when _avg is null then null when _rev > 0 then _avg * greatest(0.05, 1 - _com::numeric / _rev) else _avg end;
  _need := case when _profit >= 0 then 0 when _net is null or _net <= 0 then null else ceil((-_profit) / _net)::int end;
  if _gone > 0 then
    _prev := _rev::numeric * _days / _gone; _pcom := _com::numeric * _days / _gone;
    _pprofit := round(_prev - _rent - _sal - _pcom - _exp)::bigint;
  end if;
  return jsonb_build_object(
    'cycle_start', _s, 'cycle_end', _e, 'days', _days, 'days_gone', _gone, 'days_left', greatest(0, _e - _today), 'over', _e < _today,
    'revenue_kobo', _rev, 'rent_kobo', _rent, 'rent_per_day_kobo', round(_rent::numeric / _days)::bigint,
    'rent_accrued_kobo', round(_rent::numeric * _gone / _days)::bigint,
    'salary_full_kobo', _sal, 'salary_half_kobo', round(_sal * (100 - coalesce((private.cc_cfg()->>'loss_pct')::int, 50)) / 100.0)::bigint,
    'headcount', _hc, 'commission_kobo', _com, 'expenses_kobo', _exp, 'costs_kobo', _costs, 'profit_kobo', _profit,
    'clothes', _units, 'avg_item_kobo', round(_avg)::bigint, 'net_item_kobo', round(_net)::bigint, 'clothes_needed', _need,
    'projected_profit_kobo', _pprofit, 'loss_pct', coalesce((private.cc_cfg()->>'loss_pct')::int, 50),
    'closed', _c.cycle_start is not null, 'result', _c.result, 'salary_pct', _c.salary_pct,
    'closed_at', _c.closed_at, 'salaries_paid_at', _c.salaries_paid_at);
end $$;

-- ---------------------------------------------------------------- staff and super admin: the company board
create or replace function public.company_board(_cycle date default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s date; _e date; _me public.company_cycle_salaries; _r record;
        _rentcat uuid := (select id from public.expense_categories where name = 'Rent');
        _salcat uuid := (select id from public.expense_categories where name = 'Salaries');
begin
  if not private.is_staff() or not (private.sees_company_money() or (private.is_super_admin() and private.is_active())) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  _s := case when _cycle is null then private.cc_current() else private.ia_period_start(_cycle) end;
  _e := private.ia_period_end(_s);
  select * into _r from private.salary_roster() x where x.user_id = auth.uid();
  select * into _me from public.company_cycle_salaries where cycle_start = _s and user_id = auth.uid();
  return private.cc_figures(_s) || jsonb_build_object(
    'current_cycle', private.cc_current(),
    'me', case when _r.user_id is null and _me.user_id is null then null else jsonb_build_object(
       'full_kobo', coalesce(_me.full_kobo, _r.full_kobo), 'savings_pct', coalesce(_me.savings_pct, _r.savings_pct),
       'pct', _me.pct, 'due_kobo', _me.due_kobo, 'savings_kobo', _me.savings_kobo, 'take_home_kobo', _me.take_home_kobo) end,
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'category', c.name, 'spent_on', x.spent_on,
        'amount_kobo', x.amount_kobo, 'note', x.decision_note, 'auto', x.source_key is not null,
        'proofs', coalesce((select jsonb_agg(jsonb_build_object('id', ev.id, 'kind', ev.kind, 'path', ev.storage_path) order by ev.created_at)
                              from public.evidence ev where ev.expense_id = x.id), '[]'::jsonb)) order by x.spent_on desc, x.created_at desc)
      from public.expenses x left join public.expense_categories c on c.id = x.category_id
     where x.status = 'approved' and x.spent_on between _s and _e
       and x.category_id is distinct from _rentcat and x.category_id is distinct from _salcat and coalesce(x.source_key, '') not like 'ia-pay-%'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('cycle_start', cycle_start, 'cycle_end', cycle_end, 'revenue_kobo', revenue_kobo,
        'costs_kobo', rent_kobo + salary_full_kobo + commission_kobo + expenses_kobo, 'profit_kobo', profit_kobo, 'result', result,
        'salary_pct', salary_pct, 'salaries_paid_at', salaries_paid_at) order by cycle_start desc)
      from (select * from public.company_cycles order by cycle_start desc limit 12) h), '[]'::jsonb));
end $$;

-- My salary for the home screen.
create or replace function public.my_pay_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _r record; _s date := private.cc_current(); _f jsonb; _last public.company_cycle_salaries; _lc public.company_cycles;
begin
  if _u is null or not private.is_staff() or not private.is_active() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _r from private.salary_roster() x where x.user_id = _u;
  select s.* into _last from public.company_cycle_salaries s where s.user_id = _u order by s.cycle_start desc limit 1;
  if _last.cycle_start is not null then select * into _lc from public.company_cycles where cycle_start = _last.cycle_start; end if;
  if _r.user_id is null then return jsonb_build_object('has_salary', false); end if;
  _f := private.cc_figures(_s);
  return jsonb_build_object('has_salary', true, 'job_title', _r.job_title, 'full_kobo', _r.full_kobo,
    'half_kobo', round(_r.full_kobo * (100 - (_f->>'loss_pct')::int) / 100.0)::bigint, 'savings_pct', _r.savings_pct,
    'cycle_start', _s, 'cycle_end', _f->'cycle_end', 'days_left', _f->'days_left',
    'profit_kobo', _f->'profit_kobo', 'projected_profit_kobo', _f->'projected_profit_kobo', 'clothes_needed', _f->'clothes_needed',
    'last', case when _last.cycle_start is null then null else jsonb_build_object('cycle_start', _last.cycle_start, 'cycle_end', _lc.cycle_end,
       'result', _lc.result, 'pct', _last.pct, 'due_kobo', _last.due_kobo, 'savings_kobo', _last.savings_kobo, 'take_home_kobo', _last.take_home_kobo,
       'paid_at', _lc.salaries_paid_at) end);
end $$;

-- ---------------------------------------------------------------- close and pay
create or replace function private.cc_email(_user uuid, _heading text, _lines jsonb, _key text, _url text default 'https://laundrypoint.app/staff/company', _label text default 'Open company money')
returns void language plpgsql security definer set search_path = ''
as $$
declare _p public.profiles;
begin
  _lines := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(_lines) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> '');
  select * into _p from public.profiles where id = _user;
  insert into public.user_notifications (user_id, title, body, kind) values (_user, left(_heading, 140), _lines->>0, 'salary');
  if _p.email is not null and _p.email not like '%.invalid' then
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (_user, _p.email, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines, 'cta_url', _url, 'cta_label', _label), _key)
    on conflict (idempotency_key) do nothing;
  end if;
end $$;

create or replace function private.cc_notify_admin(_heading text, _lines jsonb, _key text) returns void
language plpgsql security definer set search_path = ''
as $$
declare _e text;
begin
  _lines := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(_lines) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> '');
  for _e in select distinct lower(trim(x)) from jsonb_array_elements_text(coalesce(private.cc_cfg()->'notify_admin', '[]'::jsonb)) x where trim(x) like '%@%.%' loop
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (null, _e, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
            'cta_url', 'https://laundrypoint.app/admin/cycles', 'cta_label', 'Open profit and salaries'), _key || '-' || _e)
    on conflict (idempotency_key) do nothing;
  end loop;
end $$;

create or replace function public.admin_cycle_close(_cycle date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(_cycle); _f jsonb; _profit bigint; _pct smallint; _r record; _due bigint; _sav bigint; _tot bigint := 0; _n int := 0;
        _label text;
begin
  perform private.require_super_admin();
  if _cycle is null or _s < (private.cc_cfg()->>'first_cycle')::date then raise exception 'invalid_cycle' using errcode = 'P0001'; end if;
  if private.ia_period_end(_s) >= private.today_lagos() then raise exception 'cycle_not_over' using errcode = 'P0001'; end if;
  if exists (select 1 from public.company_cycles where cycle_start = _s) then raise exception 'cycle_already_closed' using errcode = 'P0001'; end if;
  if exists (select 1 from public.expenses where status = 'pending' and spent_on between _s and private.ia_period_end(_s)) then
    raise exception 'pending_expenses_in_cycle' using errcode = 'P0001';
  end if;
  _f := private.cc_figures(_s);
  _profit := (_f->>'profit_kobo')::bigint;
  _pct := case when _profit >= 0 then 100 else 100 - (_f->>'loss_pct')::int end;
  _label := to_char(_s, 'FMDD Mon') || ' to ' || to_char(private.ia_period_end(_s), 'FMDD Mon YYYY');
  insert into public.company_cycles (cycle_start, cycle_end, revenue_kobo, rent_kobo, salary_full_kobo, commission_kobo, expenses_kobo, profit_kobo,
                                     result, salary_pct, salary_due_kobo, headcount, clothes, closed_by)
  values (_s, private.ia_period_end(_s), (_f->>'revenue_kobo')::bigint, (_f->>'rent_kobo')::bigint, (_f->>'salary_full_kobo')::bigint,
          (_f->>'commission_kobo')::bigint, (_f->>'expenses_kobo')::bigint, _profit, case when _profit >= 0 then 'profit' else 'loss' end,
          _pct, 0, (_f->>'headcount')::int, coalesce((_f->>'clothes')::int, 0), auth.uid());
  for _r in select * from private.salary_roster() loop
    _due := round(_r.full_kobo * _pct / 100.0)::bigint;
    _sav := round(_due * _r.savings_pct / 100.0)::bigint;
    insert into public.company_cycle_salaries (cycle_start, user_id, job_title, full_kobo, pct, due_kobo, savings_pct, savings_kobo, take_home_kobo)
    values (_s, _r.user_id, _r.job_title, _r.full_kobo, _pct, _due, _r.savings_pct, _sav, _due - _sav);
    _tot := _tot + _due; _n := _n + 1;
    perform private.cc_email(_r.user_id,
      case when _profit >= 0 then 'We closed ' || _label || ' in profit: full salary' else 'We closed ' || _label || ' at a loss: half salary' end,
      jsonb_build_array(
        'Money in: ' || private.naira((_f->>'revenue_kobo')::bigint) || '. Costs: ' || private.naira((_f->>'costs_kobo')::bigint) ||
          ' (rent ' || private.naira((_f->>'rent_kobo')::bigint) || ', salaries ' || private.naira((_f->>'salary_full_kobo')::bigint) ||
          ', agent commission ' || private.naira((_f->>'commission_kobo')::bigint) || ', other expenses ' || private.naira((_f->>'expenses_kobo')::bigint) || ').',
        case when _profit >= 0 then 'Result: ' || private.naira(_profit) || ' profit. Everyone gets 100% of their salary.'
             else 'Result: ' || private.naira(-_profit) || ' loss. Everyone gets ' || _pct || '% of their salary this time.' end,
        'Your salary: ' || private.naira(_due) || ' (' || _pct || '% of ' || private.naira(_r.full_kobo) || '). Savings (' || _r.savings_pct || '%): ' || private.naira(_sav) || '. You will receive ' || private.naira(_due - _sav) || '.',
        'You will get another message when it has been paid. Every expense, with its receipt, is in Company money.'),
      'cc-close-' || _s || '-' || _r.user_id);
  end loop;
  update public.company_cycles set salary_due_kobo = _tot where cycle_start = _s;
  return jsonb_build_object('cycle_start', _s, 'result', case when _profit >= 0 then 'profit' else 'loss' end, 'pct', _pct, 'people', _n, 'total_kobo', _tot);
end $$;

create or replace function public.admin_cycle_mark_paid(_cycle date, _reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(_cycle); _c public.company_cycles; _l public.company_cycle_salaries; _saved bigint := 0;
        _ref text := nullif(btrim(coalesce(_reference, '')), ''); _label text;
begin
  perform private.require_super_admin();
  select * into _c from public.company_cycles where cycle_start = _s for update;
  if not found then raise exception 'cycle_not_closed' using errcode = 'P0001'; end if;
  if _c.salaries_paid_at is not null then raise exception 'salaries_already_paid' using errcode = 'P0001'; end if;
  if _ref is null or length(_ref) < 3 then raise exception 'reference_required' using errcode = 'P0001'; end if;
  _label := to_char(_c.cycle_start, 'FMDD Mon') || ' to ' || to_char(_c.cycle_end, 'FMDD Mon YYYY');
  perform set_config('lp.cycle_pay', '1', true);
  for _l in select * from public.company_cycle_salaries where cycle_start = _s loop
    if _l.savings_kobo > 0 then
      insert into public.savings_entries (staff_id, kind, month, salary_kobo, pct, amount_kobo, take_home_kobo, reference, created_by)
      values (_l.user_id, 'deposit', date_trunc('month', _s)::date, _l.due_kobo, _l.savings_pct, _l.savings_kobo, _l.take_home_kobo, left(_ref, 120), auth.uid())
      on conflict do nothing;
      _saved := _saved + _l.savings_kobo;
    end if;
    perform private.cc_email(_l.user_id, 'Salary paid: ' || private.naira(_l.take_home_kobo),
      jsonb_build_array('We have paid your salary for ' || _label || ': ' || private.naira(_l.take_home_kobo) || ' to your bank account.',
        'That is ' || _l.pct || '% of ' || private.naira(_l.full_kobo) || ' = ' || private.naira(_l.due_kobo) || ', less ' || private.naira(_l.savings_kobo) || ' put into your savings (' || _l.savings_pct || '%).',
        'Your savings are paid to you in full when you leave. Payment reference: ' || _ref || '.'),
      'cc-paid-' || _s || '-' || _l.user_id, 'https://laundrypoint.app/staff/savings', 'Open my savings');
  end loop;
  insert into public.salary_months (month, total_salary_kobo, total_saved_kobo, confirmed_by, confirmed_at)
  values (date_trunc('month', _s)::date, _c.salary_due_kobo, _saved, auth.uid(), now()) on conflict (month) do nothing;
  perform private.post_cost('salaries-cycle-' || _s, 'Salaries',
    'Salaries for ' || _label || ' (' || _c.headcount || ' staff, ' || _c.salary_pct || '%)', _c.salary_due_kobo, _c.cycle_end);
  update public.company_cycles set salaries_paid_at = now(), salaries_paid_by = auth.uid(), reference = left(_ref, 120) where cycle_start = _s;
  return jsonb_build_object('ok', true, 'saved_kobo', _saved);
end $$;

-- Super admin page data.
create or replace function public.admin_cycles() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _cur date := private.cc_current(); _prev date := (private.cc_current() - interval '1 month')::date;
begin
  perform private.require_super_admin();
  return jsonb_build_object('current', private.cc_figures(_cur),
    'to_close', case when _prev >= (private.cc_cfg()->>'first_cycle')::date and not exists (select 1 from public.company_cycles where cycle_start = _prev)
                     then private.cc_figures(_prev) || jsonb_build_object('pending_expenses',
                          (select count(*) from public.expenses where status = 'pending' and spent_on between _prev and private.ia_period_end(_prev))) end,
    'roster', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'name', r.name, 'job_title', r.job_title, 'full_kobo', r.full_kobo, 'savings_pct', r.savings_pct,
        'bank', (select sp.bank_name || ' · ' || sp.bank_account_number || ' · ' || sp.bank_account_name from public.staff_profiles sp where sp.user_id = r.user_id)) order by r.name)
      from private.salary_roster() r), '[]'::jsonb),
    'cycles', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('lines', (select jsonb_agg(to_jsonb(l) || jsonb_build_object('name', p.full_name,
          'bank', (select sp.bank_name || ' · ' || sp.bank_account_number || ' · ' || sp.bank_account_name from public.staff_profiles sp where sp.user_id = l.user_id)) order by p.full_name)
        from public.company_cycle_salaries l join public.profiles p on p.id = l.user_id where l.cycle_start = c.cycle_start)) order by c.cycle_start desc)
      from (select * from public.company_cycles order by cycle_start desc limit 12) c), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- lock closed cycles
create or replace function private.expense_cycle_lock() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(new.source_key, '') like 'salaries-cycle-%' then return new; end if;
  if tg_op = 'INSERT' and exists (select 1 from public.company_cycles c where new.spent_on between c.cycle_start and c.cycle_end) then
    raise exception 'cycle_closed' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and exists (select 1 from public.company_cycles c where old.spent_on between c.cycle_start and c.cycle_end) then
    raise exception 'cycle_closed' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists expenses_cycle_lock on public.expenses;
create trigger expenses_cycle_lock before insert or update on public.expenses for each row execute function private.expense_cycle_lock();

-- ---------------------------------------------------------------- warnings and reminders (daily)
create or replace function public.cc_daily() returns integer
language plpgsql security definer set search_path = ''
as $$
declare _today date := private.today_lagos(); _s date := private.cc_current(); _prev date := (private.cc_current() - interval '1 month')::date;
        _f jsonb; _r record; _n int := 0; _need text;
begin
  -- Early warning on the warn day when the cycle is heading for a loss.
  if extract(day from _today)::int = coalesce((private.cc_cfg()->>'warn_day')::int, 20) and not exists (select 1 from public.cycle_warnings where cycle_start = _s) then
    _f := private.cc_figures(_s);
    if coalesce((_f->>'projected_profit_kobo')::bigint, 0) < 0 then
      insert into public.cycle_warnings (cycle_start, projected_kobo) values (_s, (_f->>'projected_profit_kobo')::bigint);
      _need := coalesce((_f->>'clothes_needed')::text, 'more');
      for _r in select * from private.salary_roster() loop
        perform private.cc_email(_r.user_id, 'Heads-up: this cycle is heading for a loss',
          jsonb_build_array('At the pace so far, we would close ' || to_char(_s, 'FMDD Mon') || ' to ' || to_char(private.ia_period_end(_s), 'FMDD Mon') || ' about ' || private.naira(-(_f->>'projected_profit_kobo')::bigint) || ' short.',
            'Right now we need about ' || _need || ' more clothes paid for to break even. A loss means everyone gets half salary.',
            'There are ' || (_f->>'days_left') || ' days left. Every client counts: follow up unpaid orders and bring in new ones.'),
          'cc-warn-' || _s || '-' || _r.user_id);
        _n := _n + 1;
      end loop;
    end if;
  end if;
  -- Remind the super admin to close the last cycle.
  if _prev >= (private.cc_cfg()->>'first_cycle')::date and not exists (select 1 from public.company_cycles where cycle_start = _prev) then
    perform private.cc_notify_admin('Close the cycle ' || to_char(_prev, 'FMDD Mon') || ' to ' || to_char(private.ia_period_end(_prev), 'FMDD Mon YYYY'),
      jsonb_build_array('The cycle has ended. Approve or reject any pending expenses dated in it, then close it in Profit and salaries.',
        'Closing works out profit or loss, locks the cycle and emails every salaried staff member their salary for it.'),
      'cc-remind-' || _prev || '-' || _today);
  end if;
  return _n;
end $$;
select cron.schedule('company-cycle-daily', '5 8 * * *', 'select public.cc_daily()');

-- ---------------------------------------------------------------- suggestions
create or replace function public.send_suggestion(_body text, _anonymous boolean default false) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare _id uuid; _recent int;
begin
  if not private.is_staff() or not private.is_active() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(_body, ''))) < 3 then raise exception 'suggestion_too_short' using errcode = 'P0001'; end if;
  select count(*) into _recent from public.staff_suggestions where (user_id = auth.uid() or anonymous) and created_at > now() - interval '1 hour';
  if _recent >= 10 then raise exception 'too_many_suggestions' using errcode = 'P0001'; end if;
  insert into public.staff_suggestions (user_id, body, anonymous) values (case when coalesce(_anonymous, false) then null else auth.uid() end, btrim(left(_body, 2000)), coalesce(_anonymous, false))
  returning id into _id;
  insert into public.user_notifications (user_id, title, body, kind)
  select r.user_id, 'New staff suggestion', left(btrim(_body), 140), 'staff' from public.user_roles r where r.role = 'super_admin';
  return _id;
end $$;

create or replace function public.my_suggestions() returns jsonb
language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(jsonb_build_object('id', id, 'body', body, 'status', status, 'reply', reply, 'replied_at', replied_at, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
        from (select * from public.staff_suggestions where user_id = auth.uid() order by created_at desc limit 50) s $$;

create or replace function public.admin_suggestions() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_super_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'body', s.body, 'status', s.status, 'reply', s.reply, 'replied_at', s.replied_at, 'created_at', s.created_at,
      'anonymous', s.anonymous, 'name', case when s.anonymous then null else p.full_name end) order by (s.status = 'new') desc, s.created_at desc)
    from public.staff_suggestions s left join public.profiles p on p.id = s.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_answer_suggestion(_id uuid, _status text, _reply text) returns void
language plpgsql security definer set search_path = ''
as $$
declare _s public.staff_suggestions; _r text := nullif(btrim(coalesce(_reply, '')), '');
begin
  perform private.require_super_admin();
  if _status not in ('new', 'read', 'done') then raise exception 'invalid_status' using errcode = 'P0001'; end if;
  select * into _s from public.staff_suggestions where id = _id for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  update public.staff_suggestions set status = _status,
         reply = coalesce(left(_r, 2000), reply), replied_by = case when _r is not null then auth.uid() else replied_by end,
         replied_at = case when _r is not null then now() else replied_at end
   where id = _id;
  if _r is not null and _s.user_id is not null then
    insert into public.user_notifications (user_id, title, body, kind) values (_s.user_id, 'Reply to your suggestion', left(_r, 140), 'staff');
  end if;
end $$;

-- ---------------------------------------------------------------- pay terms
create or replace function private.pay_terms_kinds(_u uuid) returns text[]
language sql stable security definer set search_path = ''
as $$
  select array_remove(array[
    case when exists (select 1 from public.user_roles where user_id = _u and role not in ('delivery_agent', 'commission_agent', 'super_admin')) then 'salary' end,
    case when exists (select 1 from public.user_roles where user_id = _u and role = 'delivery_agent') then 'commission' end], null)
$$;

create or replace function public.my_pay_terms() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _v text := private.cc_cfg()->>'terms_version'; _a public.pay_terms_acceptances; _r record;
begin
  if _u is null or not private.is_staff() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _a from public.pay_terms_acceptances where user_id = _u and version = _v;
  select * into _r from public.staff_pay where user_id = _u;
  return jsonb_build_object('version', _v, 'kinds', to_jsonb(private.pay_terms_kinds(_u)), 'accepted_at', _a.accepted_at,
    'needed', cardinality(private.pay_terms_kinds(_u)) > 0 and _a.user_id is null,
    'salary_kobo', case when _r.active then _r.base_salary_kobo end, 'savings_pct', coalesce(_r.savings_pct, 10),
    'loss_pct', coalesce((private.cc_cfg()->>'loss_pct')::int, 50), 'rent_kobo', private.cc_rent(), 'scale', private.ia_cfg()->'scale');
end $$;

create or replace function public.accept_pay_terms(_version text) returns void
language plpgsql security definer set search_path = ''
as $$
declare _u uuid := auth.uid();
begin
  if _u is null or not private.is_staff() or not private.is_active() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if _version is distinct from private.cc_cfg()->>'terms_version' then raise exception 'agreement_version_invalid' using errcode = 'P0001'; end if;
  insert into public.pay_terms_acceptances (user_id, version, kinds) values (_u, _version, private.pay_terms_kinds(_u))
  on conflict (user_id, version) do nothing;
end $$;

create or replace function public.my_staff_state() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _sp public.staff_profiles; _pay public.staff_pay; _v text := private.cc_cfg()->>'terms_version';
begin
  if _u is null or not private.is_staff() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _sp from public.staff_profiles where user_id = _u;
  select * into _pay from public.staff_pay where user_id = _u;
  return jsonb_build_object('onboarding_status', coalesce(_sp.onboarding_status, 'incomplete'), 'review_note', _sp.review_note,
    'must_change_password', coalesce(_sp.must_change_password, false),
    'job_title', _pay.job_title, 'salary_kobo', case when _pay.active then _pay.base_salary_kobo end,
    'terms_needed', cardinality(private.pay_terms_kinds(_u)) > 0 and not exists (select 1 from public.pay_terms_acceptances a where a.user_id = _u and a.version = _v),
    'profile', to_jsonb(_sp) - 'user_id' - 'initial_pw_hash' - 'verified_by' - 'created_at' - 'updated_at');
end $$;

-- ---------------------------------------------------------------- one salary per person
create or replace function public.set_staff_pay(_user uuid, _job_title text, _base bigint, _boosted bigint, _monthly_target bigint, _weekly boolean, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_super_admin();
  if not exists (select 1 from public.user_roles where user_id = _user) then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if coalesce(_active, false) and coalesce(_base, 0) > 0
     and not exists (select 1 from public.user_roles where user_id = _user and role not in ('delivery_agent', 'commission_agent')) then
    raise exception 'marketing_agent_has_no_salary' using errcode = 'P0001';
  end if;
  if _base is null or _base < 0 or _base > 100000000000 or length(coalesce(_job_title, '')) > 80 then raise exception 'invalid_pay' using errcode = 'P0001'; end if;
  insert into public.staff_pay (user_id, job_title, base_salary_kobo, boosted_salary_kobo, monthly_target_kobo, earns_weekly_bonus, active, hired_on)
  values (_user, nullif(trim(_job_title), ''), _base, _base, null, false, coalesce(_active, true), private.today_lagos())
  on conflict (user_id) do update set job_title = excluded.job_title, base_salary_kobo = excluded.base_salary_kobo,
    boosted_salary_kobo = excluded.base_salary_kobo, monthly_target_kobo = null, earns_weekly_bonus = false, active = excluded.active, updated_at = now();
end $$;

-- Retire the weekly team bonus for everyone.
update public.staff_pay set earns_weekly_bonus = false, boosted_salary_kobo = base_salary_kobo, monthly_target_kobo = null;

-- Old monthly confirmation only for months before the cycle system (a cycle's salaries are confirmed in Profit and salaries;
-- its savings are filed under the calendar month the cycle starts in).
create or replace function private.confirm_salaries_guard() returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.month >= '2026-12-01' and coalesce(current_setting('lp.cycle_pay', true), '') <> '1' then
    raise exception 'use_profit_and_salaries' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists salary_months_guard on public.salary_months;
create trigger salary_months_guard before insert on public.salary_months for each row execute function private.confirm_salaries_guard();

-- Dismissed staff come off salary automatically.
create or replace function private.profile_dismissed_pay() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'dismissed' and old.status is distinct from 'dismissed' then
    update public.staff_pay set active = false, updated_at = now() where user_id = new.id and active;
  end if;
  return new;
end $$;
drop trigger if exists profiles_dismissed_pay on public.profiles;
create trigger profiles_dismissed_pay after update of status on public.profiles for each row execute function private.profile_dismissed_pay();

-- ---------------------------------------------------------------- grants
do $$
declare f text;
begin
  foreach f in array array['private.cc_cfg()', 'private.cc_rent()', 'private.cc_current()', 'private.salary_roster()', 'private.cc_paid_items(date, date)',
    'private.cc_commission(date)', 'private.cc_figures(date)', 'private.cc_email(uuid, text, jsonb, text, text, text)', 'private.cc_notify_admin(text, jsonb, text)',
    'private.expense_cycle_lock()', 'private.pay_terms_kinds(uuid)', 'private.confirm_salaries_guard()', 'private.profile_dismissed_pay()']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  foreach f in array array['public.company_board(date)', 'public.my_pay_overview()', 'public.admin_cycle_close(date)', 'public.admin_cycle_mark_paid(date, text)',
    'public.admin_cycles()', 'public.send_suggestion(text, boolean)', 'public.my_suggestions()', 'public.admin_suggestions()',
    'public.admin_answer_suggestion(uuid, text, text)', 'public.my_pay_terms()', 'public.accept_pay_terms(text)', 'public.my_staff_state()',
    'public.set_staff_pay(uuid, text, bigint, bigint, bigint, boolean, boolean)']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
  execute 'revoke all on function public.cc_daily() from public, anon, authenticated';
end $$;
