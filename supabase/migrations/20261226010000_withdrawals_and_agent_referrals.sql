-- 1. Marketing agents request their closed-cycle commission before it is paid.
alter table public.inhouse_agent_periods add column if not exists requested_at timestamptz;

create or replace function public.ia_request_withdrawal() returns jsonb language plpgsql security definer set search_path = '' as $$
declare _u uuid := auth.uid(); _total bigint; _n int; _bank text; _name text;
begin
  if _u is null or not private.is_active() or not exists (select 1 from public.user_roles where user_id = _u and role::text = 'delivery_agent') then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select bank_name || ' · ' || bank_account_number || ' · ' || bank_account_name into _bank from public.staff_profiles where user_id = _u;
  if _bank is null then raise exception 'bank_missing' using errcode = 'P0001'; end if;
  with r as (update public.inhouse_agent_periods set requested_at = now() where user_id = _u and status = 'due' and requested_at is null returning pay_kobo)
  select coalesce(sum(pay_kobo), 0), count(*) into _total, _n from r;
  if _n = 0 then raise exception 'nothing_to_withdraw' using errcode = 'P0001'; end if;
  select full_name into _name from public.profiles where id = _u;
  perform private.ia_notify_admin('Withdrawal request: ' || coalesce(_name, 'agent') || ' · ' || private.naira(_total),
    jsonb_build_array(coalesce(_name, 'An agent') || ' asked to withdraw ' || private.naira(_total) || ' of commission.', 'Pay to: ' || _bank,
      'After paying, mark it paid in Marketing agent pay.'), 'ia-withdraw-' || _u || '-' || private.today_lagos());
  return jsonb_build_object('total_kobo', _total);
end $$;
revoke all on function public.ia_request_withdrawal() from public, anon;
grant execute on function public.ia_request_withdrawal() to authenticated;

-- 2. Agent referrals: 5% of a referred agent's commission for 30 days from their first paid order.
update public.settings set value = value || '{"referral_pct":5,"referral_days":30,"referral_from":"2026-12-25"}' where key = 'inhouse_agents';
update public.settings set value = value || '{"terms_version":"2026-12-26"}' where key = 'company_cycle';

alter table public.ia_commission_lines drop constraint if exists ia_commission_lines_kind_check;
alter table public.ia_commission_lines add constraint ia_commission_lines_kind_check check (kind in ('order', 'adjustment', 'carry', 'subscription', 'referral_in', 'referral_out'));

create table if not exists public.ia_referrals (
  recruit_id uuid primary key references public.profiles(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  set_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (recruit_id <> referrer_id)
);
alter table public.ia_referrals enable row level security;
revoke all on public.ia_referrals from anon, authenticated;

create or replace function private.ia_ref_start(_recruit uuid) returns date language sql stable security definer set search_path = '' as $$
  select min(x.paid_on) from private.xa_paid_orders(_recruit, date '2026-01-01', private.today_lagos()) x $$;

-- A client who was ever the referrer's does not earn the referrer anything through a recruit.
create or replace function private.ia_was_client(_agent uuid, _customer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.audit_log a where a.table_name = 'client_attributions'
    and a.old_data->>'agent_id' = _agent::text and a.old_data->>'customer_id' = _customer::text) $$;

create or replace function private.ia_both_active(_a uuid, _b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
           where pl.user_id in (_a, _b) and pl.active and coalesce(p.status::text, 'active') = 'active') = 2 $$;

-- What the referrer is due from a recruit for a cycle that has not been closed yet.
create or replace function private.ia_ref_live(_recruit uuid, _referrer uuid, _s date) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare _e date := private.ia_period_end(_s); _from date; _w date := private.ia_ref_start(_recruit); _to date; _units int; _pct numeric; _sum numeric; _subs numeric;
        _legacy numeric := coalesce((private.ia_cfg()->>'legacy_pct')::numeric, 30);
begin
  if _w is null or not private.ia_both_active(_recruit, _referrer) then return 0; end if;
  _to := _w + coalesce((private.ia_cfg()->>'referral_days')::int, 30) - 1;
  select greatest(_s, coalesce(first_period, _s)) into _from from public.inhouse_agent_plans where user_id = _recruit;
  select coalesce(sum(units), 0) into _units from private.ia_period_orders(_recruit, _from, _e);
  _pct := private.ia_pct(_units);
  select coalesce(sum(x.paid_kobo * case when x.legacy then _legacy else _pct * x.factor end / 100), 0) into _sum
    from private.ia_period_orders(_recruit, _from, _e) x where x.paid_on between _w and _to and not private.ia_was_client(_referrer, x.customer_id);
  select coalesce(sum(y.amount_kobo * y.rate_pct / 100), 0) into _subs
    from private.ia_period_subs(_recruit, _from, _e) y where y.paid_on between _w and _to and not private.ia_was_client(_referrer, y.customer_id);
  return round((_sum + _subs) * coalesce((private.ia_cfg()->>'referral_pct')::numeric, 5) / 100)::bigint;
end $$;

-- Move the share between the two agents when a cycle is closed.
create or replace function private.ia_apply_referrals(_s date) returns void language plpgsql security definer set search_path = '' as $$
declare _r public.ia_referrals; _e date := private.ia_period_end(_s); _w date; _to date; _base bigint; _share bigint; _have bigint; _a text; _b text;
begin
  for _r in select * from public.ia_referrals loop
    if not private.ia_both_active(_r.recruit_id, _r.referrer_id) then continue; end if;
    if exists (select 1 from public.ia_commission_lines where user_id = _r.recruit_id and period_start = _s and kind = 'referral_out') then continue; end if;
    if not exists (select 1 from public.inhouse_agent_periods where user_id = _r.referrer_id and period_start = _s) then continue; end if;
    select pay_kobo into _have from public.inhouse_agent_periods where user_id = _r.recruit_id and period_start = _s and status in ('due', 'none');
    if _have is null or _have <= 0 then continue; end if;
    _w := private.ia_ref_start(_r.recruit_id);
    if _w is null then continue; end if;
    _to := _w + coalesce((private.ia_cfg()->>'referral_days')::int, 30) - 1;
    select coalesce(sum(l.pay_kobo), 0) into _base from public.ia_commission_lines l
     where l.user_id = _r.recruit_id and l.period_start = _s and (
       (l.kind = 'order' and exists (select 1 from private.xa_paid_orders(_r.recruit_id, _w, least(_to, _e)) x
                                      where x.order_id = l.order_id and not private.ia_was_client(_r.referrer_id, x.customer_id)))
       or (l.kind = 'subscription' and exists (select 1 from public.payments p where p.id = l.payment_id
              and (p.paid_at at time zone 'Africa/Lagos')::date between _w and _to and not private.ia_was_client(_r.referrer_id, p.customer_id))));
    _share := least(_have, round(_base * coalesce((private.ia_cfg()->>'referral_pct')::numeric, 5) / 100)::bigint);
    if _share <= 0 then continue; end if;
    select full_name into _a from public.profiles where id = _r.recruit_id;
    select full_name into _b from public.profiles where id = _r.referrer_id;
    insert into public.ia_commission_lines (user_id, period_start, kind, paid_kobo, rate_pct, pay_kobo, note) values
      (_r.recruit_id, _s, 'referral_out', 0, null, -_share, '5% to ' || coalesce(_b, 'the agent who brought you')),
      (_r.referrer_id, _s, 'referral_in', 0, null, _share, '5% from ' || coalesce(_a, 'an agent you brought'));
    update public.inhouse_agent_periods set pay_kobo = pay_kobo - _share, status = case when pay_kobo - _share > 0 then 'due' else 'none' end
     where user_id = _r.recruit_id and period_start = _s;
    update public.inhouse_agent_periods set pay_kobo = pay_kobo + _share, status = 'due'
     where user_id = _r.referrer_id and period_start = _s and status in ('due', 'none');
  end loop;
end $$;
revoke all on function private.ia_ref_start(uuid), private.ia_was_client(uuid, uuid), private.ia_both_active(uuid, uuid), private.ia_ref_live(uuid, uuid, date), private.ia_apply_referrals(date) from public, anon, authenticated;

create or replace function public.admin_ia_set_referrer(_recruit uuid, _referrer uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  if _referrer is null then
    if exists (select 1 from public.ia_commission_lines where user_id = _recruit and kind = 'referral_out') then raise exception 'referral_paid' using errcode = 'P0001'; end if;
    delete from public.ia_referrals where recruit_id = _recruit; return;
  end if;
  if _recruit = _referrer or not private.ia_both_active(_recruit, _referrer) then raise exception 'referral_invalid' using errcode = 'P0001'; end if;
  if exists (select 1 from public.ia_referrals where recruit_id = _referrer and referrer_id = _recruit) then raise exception 'referral_invalid' using errcode = 'P0001'; end if;
  if exists (select 1 from public.ia_referrals where recruit_id = _recruit) then raise exception 'referral_exists' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.inhouse_agent_plans where user_id = _recruit
                  and (enrolled_at at time zone 'Africa/Lagos')::date >= (private.ia_cfg()->>'referral_from')::date)
     or exists (select 1 from public.inhouse_agent_periods where user_id = _recruit) then
    raise exception 'referral_not_new' using errcode = 'P0001'; end if;
  insert into public.ia_referrals (recruit_id, referrer_id, set_by) values (_recruit, _referrer, auth.uid());
end $$;

create or replace function public.admin_ia_referrals() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('recruit_id', r.recruit_id, 'recruit', a.full_name, 'referrer', b.full_name,
        'starts', private.ia_ref_start(r.recruit_id), 'ends', private.ia_ref_start(r.recruit_id) + (private.ia_cfg()->>'referral_days')::int - 1) order by r.created_at desc)
      from public.ia_referrals r join public.profiles a on a.id = r.recruit_id join public.profiles b on b.id = r.referrer_id), '[]'::jsonb),
    'new_agents', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
      from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
     where pl.active and (pl.enrolled_at at time zone 'Africa/Lagos')::date >= (private.ia_cfg()->>'referral_from')::date
       and not exists (select 1 from public.ia_referrals r where r.recruit_id = p.id)
       and not exists (select 1 from public.inhouse_agent_periods x where x.user_id = p.id)), '[]'::jsonb));
end $$;
revoke all on function public.admin_ia_set_referrer(uuid, uuid), public.admin_ia_referrals() from public, anon;
grant execute on function public.admin_ia_set_referrer(uuid, uuid), public.admin_ia_referrals() to authenticated;

do $d$
declare _r record; _src text; _new text;
begin
  for _r in select * from (values
    -- live figures include the referral share (declarations first, so later patches compile)
    ('private.ia_calc', '_carry bigint;', '_carry bigint; _rin bigint := 0; _rout bigint := 0;'),
    ('private.ia_calc', 'return jsonb_build_object(''units'', _units,', 'select coalesce(sum(private.ia_ref_live(r.recruit_id, _agent, _s)), 0) into _rin from public.ia_referrals r where r.referrer_id = _agent;
  select coalesce(sum(private.ia_ref_live(_agent, r.referrer_id, _s)), 0) into _rout from public.ia_referrals r where r.recruit_id = _agent;
  return jsonb_build_object(''referral_in_kobo'', _rin, ''referral_out_kobo'', _rout, ''units'', _units,'),
    ('private.ia_calc', '''earned_kobo'', greatest(0, round(_eo + _se + _ae) + _carry)::bigint);', '''earned_kobo'', greatest(0, greatest(0, round(_eo + _se + _ae) + _carry)::bigint + _rin - _rout));'),
    -- closing a cycle moves the share before anyone is told their amount
    ('private.ia_close_period', 'for _p in select * from public.inhouse_agent_plans pl', 'create temp table if not exists _ia_closed (user_id uuid) on commit drop;
  delete from _ia_closed where true;
  for _p in select * from public.inhouse_agent_plans pl'),
    ('private.ia_close_period', 'select full_name into _name from public.profiles where id = _p.user_id;', 'insert into _ia_closed values (_p.user_id);
    _done := _done + 1;
  end loop;
  perform private.ia_apply_referrals(_start);
  for _p in select pl.* from public.inhouse_agent_plans pl join _ia_closed c on c.user_id = pl.user_id
  loop
    select units, revenue_kobo, adjust_kobo, pct, pay_kobo into _units, _paid, _adj, _pct, _pay from public.inhouse_agent_periods where user_id = _p.user_id and period_start = _start;
    select coalesce(sum(paid_kobo), 0) into _subs from public.ia_commission_lines where user_id = _p.user_id and period_start = _start and kind = ''subscription'';
    _paid := _paid - _subs;
    select full_name into _name from public.profiles where id = _p.user_id;'),
    ('private.ia_close_period', '''ia-month-'' || _p.user_id || ''-'' || _start);
    _done := _done + 1;', '''ia-month-'' || _p.user_id || ''-'' || _start);'),
    ('private.ia_close_period', 'The super admin will pay it and you will get a confirmation.', 'Open My commission and tap Withdraw. You will get a confirmation when it is paid.'),
    ('private.ia_close_period', 'After paying, mark it paid in Profit and salaries or Marketing agent pay.', 'The agent has to request it before you pay.'),
    -- only requested money is paid; deactivated agents cannot request, so they are exempt
    ('public.admin_ia_mark_paid', 'if _r is null or length(_r) < 3 then', 'if not _cancel and _x.requested_at is null and exists (select 1 from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
       where pl.user_id = _user and pl.active and coalesce(p.status::text, ''active'') = ''active'') then raise exception ''not_requested'' using errcode = ''P0001''; end if;
  if _r is null or length(_r) < 3 then'),
    ('public.admin_ia_overview', '''paid_at'', x.paid_at, ''reference'', x.reference,', '''paid_at'', x.paid_at, ''reference'', x.reference, ''requested_at'', x.requested_at, ''can_request'', exists (select 1 from public.inhouse_agent_plans q where q.user_id = x.user_id and q.active) and coalesce(p.status::text, ''active'') = ''active'','),
    ('public.ia_me', '''status'', x.status, ''paid_at''', '''status'', x.status, ''requested_at'', x.requested_at, ''paid_at'''),
    ('public.ia_me', '''history'', coalesce(', '''recruits'', coalesce((select jsonb_agg(jsonb_build_object(''name'', p.full_name, ''starts'', private.ia_ref_start(r.recruit_id),
          ''ends'', private.ia_ref_start(r.recruit_id) + (private.ia_cfg()->>''referral_days'')::int - 1,
          ''earned_kobo'', private.ia_ref_live(r.recruit_id, _p.user_id, _s) + coalesce((select sum(l.pay_kobo) from public.ia_commission_lines l where l.user_id = _p.user_id and l.kind = ''referral_in'' and l.note = ''5% from '' || p.full_name), 0)) order by r.created_at desc)
        from public.ia_referrals r join public.profiles p on p.id = r.recruit_id where r.referrer_id = _p.user_id), ''[]''::jsonb),
    ''referred_by'', (select p.full_name from public.ia_referrals r join public.profiles p on p.id = r.referrer_id where r.recruit_id = _p.user_id),
    ''history'', coalesce('),
    ('public.ia_me', '+ (_c->>''carry_kobo'')::numeric;', '+ (_c->>''carry_kobo'')::numeric + (_c->>''referral_in_kobo'')::numeric - (_c->>''referral_out_kobo'')::numeric;')
  ) v(fn, a, b) loop
    _src := pg_get_functiondef(_r.fn::regproc::oid);
    _new := replace(_src, _r.a, _r.b);
    if _new = _src then raise exception 'patch failed: % / %', _r.fn, _r.a; end if;
    execute _new;
  end loop;
end $d$;
