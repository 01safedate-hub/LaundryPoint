-- In-house delivery agents: each works for themselves on a MONTHLY target (owner, 8 Dec 2026). Washers keep salary.
--   * Month = 10th to the 9th of the next month, Lagos time. Starts 10 December 2026; pay worked out on the 10th.
--   * Target set by the agent: at least 200 units (big items count 2), steps of 50.
--   * Hit: 35% (200) rising to 36.5% (400), 38% (600), 40% (1,000+) of what their clients PAID in the month.
--   * Missed: 15% of what their clients paid.
--   * Clients are theirs through client_attributions (desk "who brought this client" or their own quick orders).
--   * Target change: every 2 months, or after 1 month if they brought at least double their target.
--   * 01laundrypoint@gmail.com gets a pay-due email per agent; admin marks it paid.
--   * The old salary is NOT switched off here: November salary is paid on 10 December. Admin stops it per agent.

insert into public.settings (key, value) values ('inhouse_agents', jsonb_build_object(
  'curve', jsonb_build_array(jsonb_build_array(200, 35), jsonb_build_array(400, 36.5), jsonb_build_array(600, 38), jsonb_build_array(1000, 40)),
  'min_target', 200, 'max_target', 6000, 'step', 50, 'miss_pct', 15, 'start_date', '2026-12-10', 'period_day', 10,
  'review_months', 2, 'early_review_multiple', 2, 'notify_admin', jsonb_build_array('01laundrypoint@gmail.com')))
on conflict (key) do nothing;

create or replace function private.ia_cfg() returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce((select value from public.settings where key = 'inhouse_agents'), '{}'::jsonb) $$;

-- First day of the pay month that contains _d (months run from the 10th).
create or replace function private.ia_period_start(_d date) returns date language sql immutable set search_path = ''
as $$ select case when extract(day from _d) >= 10 then make_date(extract(year from _d)::int, extract(month from _d)::int, 10)
                  else (make_date(extract(year from _d)::int, extract(month from _d)::int, 10) - interval '1 month')::date end $$;

create or replace function private.ia_period_end(_start date) returns date language sql immutable set search_path = ''
as $$ select ((_start + interval '1 month')::date - 1) $$;

create or replace function private.ia_pct(_units integer) returns numeric language plpgsql stable security definer set search_path = ''
as $$
declare _c jsonb := private.ia_cfg()->'curve'; _i int; _u0 numeric; _p0 numeric; _u1 numeric; _p1 numeric;
begin
  if _units <= (_c->0->>0)::numeric then return (_c->0->>1)::numeric; end if;
  for _i in 1 .. jsonb_array_length(_c) - 1 loop
    _u0 := (_c->(_i-1)->>0)::numeric; _p0 := (_c->(_i-1)->>1)::numeric; _u1 := (_c->_i->>0)::numeric; _p1 := (_c->_i->>1)::numeric;
    if _units <= _u1 then return _p0 + (_p1 - _p0) * (_units - _u0) / (_u1 - _u0); end if;
  end loop;
  return (_c->(jsonb_array_length(_c)-1)->>1)::numeric;
end $$;

create or replace function private.ia_valid_target(_u integer) returns boolean language sql stable security definer set search_path = ''
as $$ select _u is not null and _u between (private.ia_cfg()->>'min_target')::int and (private.ia_cfg()->>'max_target')::int and _u % (private.ia_cfg()->>'step')::int = 0 $$;

create or replace function private.ia_current_period() returns date language sql stable security definer set search_path = ''
as $$ select greatest(private.ia_period_start(private.today_lagos()), (private.ia_cfg()->>'start_date')::date) $$;

create table if not exists public.inhouse_agent_plans (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  active boolean not null default true,
  target_units integer check (target_units is null or (target_units between 200 and 6000 and target_units % 50 = 0)),
  next_target_units integer check (next_target_units is null or (next_target_units between 200 and 6000 and next_target_units % 50 = 0)),
  first_period date not null,
  target_since date,
  enrolled_at timestamptz not null default now(), enrolled_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.inhouse_agent_periods (
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null, period_end date not null,
  target_units integer not null, units integer not null, revenue_kobo bigint not null, orders integer not null,
  hit boolean not null, pct numeric not null, pay_kobo bigint not null,
  status text not null check (status in ('due', 'paid', 'cancelled', 'none')),
  closed_at timestamptz not null default now(), paid_at timestamptz, paid_by uuid references public.profiles(id) on delete set null,
  reference text check (reference is null or length(reference) <= 120),
  primary key (user_id, period_start)
);
do $$ declare t text; begin
  foreach t in array array['inhouse_agent_plans', 'inhouse_agent_periods'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for select using (user_id = (select auth.uid()))', t || '_own', t);
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()', t || '_audit', t);
  end loop;
end $$;

create or replace function private.ia_can_change(_p public.inhouse_agent_plans) returns boolean language sql stable security definer set search_path = ''
as $$
  select _p.target_units is null or _p.target_since is null
      or private.ia_current_period() >= (_p.target_since + make_interval(months => (private.ia_cfg()->>'review_months')::int))::date
      or exists (select 1 from public.inhouse_agent_periods x where x.user_id = _p.user_id and x.period_start >= _p.target_since
                  and x.units >= x.target_units * (private.ia_cfg()->>'early_review_multiple')::numeric)
$$;

create or replace function private.ia_notify_admin(_heading text, _lines jsonb, _key text) returns void language plpgsql security definer set search_path = ''
as $$
declare _e text;
begin
  for _e in select distinct lower(trim(x)) from jsonb_array_elements_text(coalesce(private.ia_cfg()->'notify_admin', '[]'::jsonb)) x where trim(x) like '%@%.%' loop
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (null, _e, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
            'cta_url', 'https://laundrypoint.app/admin/inhouse-agents', 'cta_label', 'Open delivery agent pay'), _key || '-' || _e)
    on conflict (idempotency_key) do nothing;
  end loop;
end $$;

create or replace function private.ia_email(_user uuid, _heading text, _lines jsonb, _key text) returns void language plpgsql security definer set search_path = ''
as $$
declare _p public.profiles;
begin
  _lines := (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(_lines) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> '');
  select * into _p from public.profiles where id = _user;
  insert into public.user_notifications (user_id, title, body, kind) values (_user, left(_heading, 140), _lines->>1, 'target');
  if _p.email is not null and _p.email not like '%.invalid' then
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (_user, _p.email, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
            'cta_url', 'https://laundrypoint.app/staff/my-target', 'cta_label', 'Open my target'), _key)
    on conflict (idempotency_key) do nothing;
  end if;
end $$;

-- Agent: own plan and live progress.
create or replace function public.ia_me() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _s date := private.ia_current_period(); _e date; _units int; _rev bigint; _n int; _t int; _c jsonb := private.ia_cfg();
begin
  select * into _p from public.inhouse_agent_plans where user_id = auth.uid();
  if not found or not _p.active then return null; end if;
  _e := private.ia_period_end(_s);
  _t := coalesce(_p.target_units, (_c->>'min_target')::int);
  select coalesce(sum(units), 0), coalesce(sum(revenue_kobo), 0), count(*) into _units, _rev, _n
    from private.xa_paid_orders(_p.user_id, greatest(_s, _p.first_period), _e);
  return jsonb_build_object(
    'target_units', _p.target_units, 'next_target_units', _p.next_target_units, 'target_set', _p.target_units is not null,
    'pct', round(private.ia_pct(_t), 1), 'miss_pct', (_c->>'miss_pct')::numeric, 'min_target', _c->'min_target', 'max_target', _c->'max_target', 'step', _c->'step',
    'can_change', private.ia_can_change(_p), 'target_since', _p.target_since, 'first_period', _p.first_period,
    'period', jsonb_build_object('start', _s, 'end', _e, 'days_left', greatest(0, _e - private.today_lagos()), 'started', private.today_lagos() >= _s,
      'units', _units, 'revenue_kobo', _rev, 'orders', _n,
      'pay_if_hit_kobo', round(_rev * private.ia_pct(_t) / 100)::bigint, 'pay_if_missed_kobo', round(_rev * (_c->>'miss_pct')::numeric / 100)::bigint),
    'unpaid', coalesce((select jsonb_agg(jsonb_build_object('order_no', o.order_no, 'client', c.full_name, 'status', o.status, 'due_kobo', private.order_amount_due(o)) order by o.created_at)
                         from public.client_attributions a join public.orders o on o.customer_id = a.customer_id and o.created_at >= a.set_at
                         join public.profiles c on c.id = o.customer_id
                        where a.agent_id = _p.user_id and o.status <> 'cancelled' and o.items_total_kobo > 0 and private.order_amount_due(o) > 0), '[]'::jsonb),
    'clients', (select count(*) from public.client_attributions a where a.agent_id = _p.user_id),
    'history', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.period_start desc) from public.inhouse_agent_periods x where x.user_id = _p.user_id), '[]'::jsonb));
end $$;

create or replace function public.ia_set_target(_units integer) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _now date := private.ia_current_period();
begin
  select * into _p from public.inhouse_agent_plans where user_id = auth.uid() for update;
  if not found or not _p.active then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not private.ia_valid_target(_units) then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  if _p.target_units is null then
    update public.inhouse_agent_plans set target_units = _units, target_since = _now, updated_at = now() where user_id = _p.user_id;
    return jsonb_build_object('ok', true, 'applies', 'now', 'pct', round(private.ia_pct(_units), 1));
  end if;
  if not private.ia_can_change(_p) then raise exception 'target_locked' using errcode = 'P0001'; end if;
  update public.inhouse_agent_plans set next_target_units = case when _units = target_units then null else _units end, updated_at = now() where user_id = _p.user_id;
  return jsonb_build_object('ok', true, 'applies', (private.ia_period_end(_now) + 1), 'pct', round(private.ia_pct(_units), 1));
end $$;

-- Admin: enrol a delivery agent (or take them off the plan).
create or replace function public.admin_ia_enroll(_user uuid, _active boolean) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _name text;
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.user_roles where user_id = _user and role = 'delivery_agent') then raise exception 'not_delivery_agent' using errcode = 'P0001'; end if;
  insert into public.inhouse_agent_plans (user_id, active, first_period, enrolled_by)
  values (_user, coalesce(_active, true), private.ia_current_period(), auth.uid())
  on conflict (user_id) do update set active = excluded.active, updated_at = now();
  if coalesce(_active, true) then
    select full_name into _name from public.profiles where id = _user;
    perform private.ia_email(_user, 'Set your monthly target',
      jsonb_build_array('Hello ' || coalesce(split_part(_name, ' ', 1), 'there') || ', from ' || to_char(private.ia_current_period(), 'FMDD Mon YYYY') || ' you are paid on the clothes your clients bring each month (10th to the 9th).',
        'Sign in and set your monthly target (at least ' || (private.ia_cfg()->>'min_target') || ' clothes). Hit it and you earn 35% to 40% of what your clients paid; miss it and you earn ' || (private.ia_cfg()->>'miss_pct') || '%.',
        'Clothes count once the client has paid. Big items such as duvets, curtains, suits and agbada count as 2.',
        'Always record your clients: at the desk they choose you as the agent who brought them, and your quick-order clients are linked to you automatically.'),
      'ia-enroll-' || _user || '-' || private.ia_current_period());
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Admin: stop the old salary, weekly bonus and old commission for an enrolled agent (after paying the last salary).
create or replace function public.admin_ia_stop_salary(_user uuid) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.inhouse_agent_plans where user_id = _user and active) then raise exception 'not_on_target_pay' using errcode = 'P0001'; end if;
  update public.staff_pay set active = false, earns_weekly_bonus = false, updated_at = now() where user_id = _user;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_ia_overview() returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _s date := private.ia_current_period(); _e date := private.ia_period_end(private.ia_current_period());
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object('period_start', _s, 'period_end', _e,
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
        'roles', (select jsonb_agg(r.role::text) from public.user_roles r where r.user_id = p.id),
        'job_title', sp.job_title, 'salary_on', coalesce(sp.active, false), 'base_kobo', sp.base_salary_kobo,
        'enrolled', coalesce(pl.active, false), 'target_units', pl.target_units, 'next_target_units', pl.next_target_units,
        'clients', (select count(*) from public.client_attributions a where a.agent_id = p.id),
        'units', case when coalesce(pl.active, false) then (select coalesce(sum(units), 0) from private.xa_paid_orders(p.id, greatest(_s, pl.first_period), _e)) end,
        'revenue_kobo', case when coalesce(pl.active, false) then (select coalesce(sum(revenue_kobo), 0) from private.xa_paid_orders(p.id, greatest(_s, pl.first_period), _e)) end)
        order by coalesce(pl.active, false) desc, p.full_name)
      from public.profiles p left join public.staff_pay sp on sp.user_id = p.id left join public.inhouse_agent_plans pl on pl.user_id = p.id
      where exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'delivery_agent') and coalesce(p.status, 'active') = 'active'), '[]'::jsonb),
    'due', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', p.full_name, 'period_start', x.period_start, 'period_end', x.period_end,
        'units', x.units, 'target_units', x.target_units, 'hit', x.hit, 'pct', x.pct, 'revenue_kobo', x.revenue_kobo, 'pay_kobo', x.pay_kobo, 'status', x.status,
        'paid_at', x.paid_at, 'reference', x.reference,
        'bank', (select sp2.bank_name || ' · ' || sp2.bank_account_number || ' · ' || sp2.bank_account_name from public.staff_profiles sp2 where sp2.user_id = x.user_id))
        order by (x.status = 'due') desc, x.period_start desc)
      from public.inhouse_agent_periods x join public.profiles p on p.id = x.user_id where x.status in ('due', 'paid', 'cancelled')), '[]'::jsonb));
end $$;

create or replace function public.admin_ia_mark_paid(_user uuid, _period date, _reference text, _cancel boolean default false) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _x public.inhouse_agent_periods; _r text := nullif(trim(coalesce(_reference, '')), '');
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _x from public.inhouse_agent_periods where user_id = _user and period_start = _period for update;
  if not found or _x.status <> 'due' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _r is null or length(_r) < 3 then raise exception 'reference_required' using errcode = 'P0001'; end if;
  update public.inhouse_agent_periods set status = case when _cancel then 'cancelled' else 'paid' end, paid_at = now(), paid_by = auth.uid(), reference = left(_r, 120)
   where user_id = _user and period_start = _period;
  if not _cancel then
    perform private.ia_email(_user, 'You have been paid ' || private.naira(_x.pay_kobo),
      jsonb_build_array('We have sent you ' || private.naira(_x.pay_kobo) || ' for ' || to_char(_x.period_start, 'FMDD Mon') || ' to ' || to_char(_x.period_end, 'FMDD Mon YYYY') || '.',
        'Payment reference: ' || _r || '.'), 'ia-paid-' || _user || '-' || _period);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Close a pay month for every enrolled agent. Idempotent.
create or replace function private.ia_close_period(_start date) returns integer language plpgsql security definer set search_path = ''
as $$
declare _p public.inhouse_agent_plans; _e date := private.ia_period_end(_start); _t int; _units int; _rev bigint; _n int; _hit boolean; _pct numeric; _pay bigint;
        _c jsonb := private.ia_cfg(); _done int := 0; _name text;
begin
  if _start <> private.ia_period_start(_start) then raise exception 'not_a_period_start' using errcode = 'P0001'; end if;
  if _e >= private.today_lagos() then raise exception 'period_not_over' using errcode = 'P0001'; end if;
  for _p in select * from public.inhouse_agent_plans pl where pl.active and pl.first_period <= _start
             and not exists (select 1 from public.inhouse_agent_periods x where x.user_id = pl.user_id and x.period_start = _start) for update
  loop
    _t := coalesce(_p.target_units, (_c->>'min_target')::int);
    select coalesce(sum(units), 0), coalesce(sum(revenue_kobo), 0), count(*) into _units, _rev, _n from private.xa_paid_orders(_p.user_id, _start, _e);
    _hit := _units >= _t;
    _pct := case when _hit then round(private.ia_pct(_t), 2) else (_c->>'miss_pct')::numeric end;
    _pay := round(_rev * _pct / 100)::bigint;
    insert into public.inhouse_agent_periods (user_id, period_start, period_end, target_units, units, revenue_kobo, orders, hit, pct, pay_kobo, status)
    values (_p.user_id, _start, _e, _t, _units, _rev, _n, _hit, _pct, _pay, case when _pay > 0 then 'due' else 'none' end);
    select full_name into _name from public.profiles where id = _p.user_id;
    if _pay > 0 then
      perform private.ia_notify_admin('Delivery agent pay due: ' || coalesce(_name, 'agent') || ' · ' || private.naira(_pay),
        jsonb_build_array(to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ': ' || coalesce(_name, 'agent') || ' brought ' || _units || ' of ' || _t || ' clothes (' || case when _hit then 'target hit' else 'target missed' end || ').',
          'Their clients paid ' || private.naira(_rev) || '. Pay ' || _pct || '%: ' || private.naira(_pay) || '.',
          'Pay to: ' || coalesce((select bank_name || ' · ' || bank_account_number || ' · ' || bank_account_name from public.staff_profiles where user_id = _p.user_id), 'bank details missing in staff profile'),
          'After paying, mark it paid in Delivery agent pay.'), 'ia-due-' || _p.user_id || '-' || _start);
    end if;
    perform private.ia_email(_p.user_id, case when _hit then 'Target hit! You earned ' || private.naira(_pay) else 'Your month: ' || _units || ' of ' || _t || ' clothes' end,
      jsonb_build_array(to_char(_start, 'FMDD Mon') || ' to ' || to_char(_e, 'FMDD Mon YYYY') || ': your clients paid for ' || _units || ' clothes (' || private.naira(_rev) || ').',
        case when _hit then 'You hit your target of ' || _t || ', so you earn ' || _pct || '%: ' || private.naira(_pay) || '.'
             else 'You missed your target of ' || _t || ', so you earn ' || _pct || '%: ' || private.naira(_pay) || '.' end,
        case when _hit and _units >= _t * 2 then 'You doubled your target. You can now raise it to earn a higher percentage.' else '' end), 'ia-month-' || _p.user_id || '-' || _start);
    update public.inhouse_agent_plans
       set target_units = coalesce(next_target_units, target_units),
           target_since = case when next_target_units is not null then _e + 1 else target_since end,
           next_target_units = null, updated_at = now()
     where user_id = _p.user_id;
    _done := _done + 1;
  end loop;
  return _done;
end $$;

create or replace function public.ia_monthly_close() returns integer language plpgsql security definer set search_path = ''
as $$ begin return private.ia_close_period((private.ia_period_start(private.today_lagos()) - interval '1 month')::date); end $$;

-- Daily; only sends in the last 3 days of the pay month.
create or replace function public.ia_send_reminders() returns integer language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_current_period(); _e date := private.ia_period_end(private.ia_current_period()); _left int; _p public.inhouse_agent_plans; _units int; _t int; _n int := 0;
begin
  _left := _e - private.today_lagos();
  if _left < 0 or _left > 2 or private.today_lagos() < _s then return 0; end if;
  for _p in select * from public.inhouse_agent_plans where active and first_period <= _s loop
    _t := coalesce(_p.target_units, (private.ia_cfg()->>'min_target')::int);
    select coalesce(sum(units), 0) into _units from private.xa_paid_orders(_p.user_id, greatest(_s, _p.first_period), _e);
    perform private.ia_email(_p.user_id,
      case when _units >= _t then 'Target reached this month!' else _units || ' of ' || _t || ' clothes · ' || (_left + 1) || ' day' || case when _left = 0 then '' else 's' end || ' left' end,
      case when _units >= _t then jsonb_build_array('Well done: your clients have paid for ' || _units || ' clothes this month.', 'Keep going: every naira your clients pay this month adds to your pay.')
           else jsonb_build_array('Your clients have paid for ' || _units || ' of your ' || _t || ' clothes. The month ends on ' || to_char(_e, 'FMDD Mon') || '.',
             'If you miss the target you earn only ' || (private.ia_cfg()->>'miss_pct') || '% of what your clients paid.',
             'Ideas: call clients whose clothes are ready but unpaid, share your LaundryPoint sticker or flyer with your phone number, visit estates, hostels and offices near you, and remind people about curtains and duvets (they count as 2).') end,
      'ia-remind-' || _p.user_id || '-' || private.today_lagos());
    _n := _n + 1;
  end loop;
  return _n;
end $$;

do $$ declare f text; begin
  foreach f in array array['private.ia_cfg()','private.ia_pct(integer)','private.ia_valid_target(integer)','private.ia_current_period()',
    'private.ia_can_change(public.inhouse_agent_plans)','private.ia_notify_admin(text,jsonb,text)','private.ia_email(uuid,text,jsonb,text)',
    'private.ia_close_period(date)','public.ia_monthly_close()','public.ia_send_reminders()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.ia_me()','public.ia_set_target(integer)','public.admin_ia_enroll(uuid,boolean)','public.admin_ia_stop_salary(uuid)',
    'public.admin_ia_overview()','public.admin_ia_mark_paid(uuid,date,text,boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- 00:30 Lagos on the 10th: close the month that just ended. 09:10 Lagos daily: last-3-days reminders.
select cron.schedule('inhouse-agents-monthly-close', '30 23 9 * *', 'select public.ia_monthly_close()');
select cron.schedule('inhouse-agents-reminders', '10 8 * * *', 'select public.ia_send_reminders()');
