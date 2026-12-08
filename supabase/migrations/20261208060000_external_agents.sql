-- External agents: independent people who bring LaundryPoint clients and are paid weekly against a target.
-- They are NOT staff: no user_roles row, so no staff screen or staff function ever opens to them.
--
-- Rules agreed with the owner (8 Dec 2026):
--   * Sign up at /agent-signup (short referral links /a/CODE). Name, phone, email, bank details, mode, weekly target.
--   * Mode: drop-off (they bring clothes to the hub; must visit the hub once before approval) or pickup (we collect).
--   * Weekly target 150 to 1,500 units (steps of 50), Monday to Sunday, Lagos time. Big items count as 2 units.
--     Pay at target: drop-off 33.3% rising to 40%, pickup 25% rising to 32%, of the target at the reference unit price.
--     150 units = N20,000 drop-off / N15,000 pickup. Missed target = 10% of what their clients actually paid.
--     Units above the target are not paid. A new target applies from the next Monday.
--   * Clients are registered by the agent (name, phone, email). The agent earns on that client for one year.
--   * Clothes count when the client has PAID; everyone sees "client has not paid yet" until then.
--   * Agent writes the order list; the desk (Bliss) receives it at the hub, corrects the count and the normal walk-in
--     flow takes over. Pickup requests need at least 20 listed pieces.
--   * Referrals: N5,000 to the referrer when the new agent hits target the second time; plus 1% of the new agent's
--     pay each week they hit target in their first two months (taken from the new agent's pay, shown in their history).
--   * 01laundrypoint@gmail.com is told about applications, order lists, pickups and every payout due; Bliss is told
--     about applications, order lists and pickups.

insert into public.settings (key, value) values ('external_agents', jsonb_build_object(
  'notify_admin', jsonb_build_array('01laundrypoint@gmail.com'),
  'notify_desk', jsonb_build_array('blissnwakor@gmail.com'),
  'reference_unit_kobo', 40000,
  'min_target', 150, 'max_target', 1500, 'target_step', 50,
  'min_pickup_pieces', 20, 'miss_pct', 10,
  'dropoff_curve', jsonb_build_array(jsonb_build_array(150, 33.3333), jsonb_build_array(300, 35), jsonb_build_array(750, 37), jsonb_build_array(1500, 40)),
  'pickup_curve', jsonb_build_array(jsonb_build_array(150, 25), jsonb_build_array(1500, 32)),
  'referral_bonus_kobo', 500000, 'referral_bonus_hits', 2, 'referral_share_pct', 1, 'referral_share_months', 2,
  'min_withdrawal_kobo', 100000, 'link_months', 12, 'terms_version', '2026-12-08'))
on conflict (key) do nothing;

create or replace function private.xa_cfg() returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce((select value from public.settings where key = 'external_agents'), '{}'::jsonb) $$;

alter table public.client_attributions drop constraint if exists client_attributions_source_check;
alter table public.client_attributions add constraint client_attributions_source_check
  check (source in ('desk', 'agent_quick_order', 'admin_change', 'external_agent'));

-- ---------------------------------------------------------------------------------------------------------------
-- Tables (read-own RLS for the agent; every write goes through the functions below)
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.external_agents (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended', 'terminated')),
  mode text not null check (mode in ('dropoff', 'pickup')),
  target_units integer not null check (target_units between 150 and 1500 and target_units % 50 = 0),
  next_target_units integer check (next_target_units is null or (next_target_units between 150 and 1500 and next_target_units % 50 = 0)),
  address text not null check (length(address) between 5 and 300),
  area text check (area is null or length(area) <= 80),
  bank_name text not null check (length(bank_name) between 2 and 60),
  bank_account_number text not null check (bank_account_number ~ '^\d{10}$'),
  bank_account_name text not null check (length(bank_account_name) between 2 and 80),
  referred_by uuid references public.external_agents(user_id) on delete set null,
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  hub_visited_at timestamptz, hub_visit_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz, reviewed_by uuid references public.profiles(id) on delete set null, review_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.external_agent_drafts (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.external_agents(user_id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  items jsonb not null default '[]'::jsonb,
  pieces integer not null default 0,
  est_kobo bigint not null default 0,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'received', 'cancelled')),
  note text check (note is null or length(note) <= 300),
  pickup_id uuid,
  order_id uuid unique references public.orders(id) on delete set null,
  submitted_at timestamptz, received_at timestamptz, received_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists external_agent_drafts_agent_idx on public.external_agent_drafts(agent_id, status);

create table if not exists public.external_agent_pickups (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.external_agents(user_id) on delete cascade,
  status text not null default 'requested' check (status in ('requested', 'done', 'cancelled')),
  pieces integer not null,
  address text not null,
  note text check (note is null or length(note) <= 300),
  requested_at timestamptz not null default now(), handled_at timestamptz, handled_by uuid references public.profiles(id) on delete set null
);
alter table public.external_agent_drafts drop constraint if exists external_agent_drafts_pickup_fk;
alter table public.external_agent_drafts add constraint external_agent_drafts_pickup_fk foreign key (pickup_id) references public.external_agent_pickups(id) on delete set null;

create table if not exists public.external_agent_weeks (
  agent_id uuid not null references public.external_agents(user_id) on delete cascade,
  week_start date not null,
  mode text not null, target_units integer not null, target_pay_kobo bigint not null,
  units integer not null, revenue_kobo bigint not null, orders integer not null,
  hit boolean not null, gross_kobo bigint not null, referral_share_kobo bigint not null default 0, net_kobo bigint not null,
  closed_at timestamptz not null default now(),
  primary key (agent_id, week_start)
);

create table if not exists public.external_agent_payouts (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.external_agents(user_id) on delete cascade,
  kind text not null check (kind in ('weekly', 'withdrawal')),
  week_start date,
  amount_kobo bigint not null check (amount_kobo > 0),
  status text not null default 'due' check (status in ('due', 'paid', 'cancelled')),
  requested_at timestamptz not null default now(), paid_at timestamptz, paid_by uuid references public.profiles(id) on delete set null,
  reference text check (reference is null or length(reference) <= 120),
  unique (agent_id, kind, week_start)
);

create table if not exists public.external_agent_ledger (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.external_agents(user_id) on delete cascade,
  kind text not null check (kind in ('weekly_pay', 'referral_share_out', 'referral_share_in', 'referral_bonus', 'payout', 'payout_cancelled', 'adjustment')),
  amount_kobo bigint not null,
  week_start date, related_agent uuid references public.external_agents(user_id) on delete set null,
  payout_id uuid references public.external_agent_payouts(id) on delete set null,
  note text, created_at timestamptz not null default now()
);
create unique index if not exists external_agent_ledger_once on public.external_agent_ledger(agent_id, kind, week_start, coalesce(related_agent, '00000000-0000-0000-0000-000000000000'::uuid))
  where kind in ('weekly_pay', 'referral_share_out', 'referral_share_in');
create unique index if not exists external_agent_ledger_bonus_once on public.external_agent_ledger(agent_id, related_agent) where kind = 'referral_bonus';

do $$ declare t text; begin
  foreach t in array array['external_agents','external_agent_drafts','external_agent_pickups','external_agent_weeks','external_agent_payouts','external_agent_ledger'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
  end loop;
end $$;
create policy external_agents_own on public.external_agents for select using (user_id = (select auth.uid()));
create policy external_agent_drafts_own on public.external_agent_drafts for select using (agent_id = (select auth.uid()));
create policy external_agent_pickups_own on public.external_agent_pickups for select using (agent_id = (select auth.uid()));
create policy external_agent_weeks_own on public.external_agent_weeks for select using (agent_id = (select auth.uid()));
create policy external_agent_payouts_own on public.external_agent_payouts for select using (agent_id = (select auth.uid()));
create policy external_agent_ledger_own on public.external_agent_ledger for select using (agent_id = (select auth.uid()));

do $$ declare t text; begin
  foreach t in array array['external_agents','external_agent_drafts','external_agent_pickups','external_agent_payouts'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------
create or replace function private.xa_is_agent(_user uuid, _approved_only boolean default true)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.external_agents a join public.profiles p on p.id = a.user_id
                     where a.user_id = _user and coalesce(p.status, 'active') = 'active' and (a.status = 'approved' or not _approved_only)) $$;

-- Percentage of the reference revenue paid at a target (straight line between the agreed points).
create or replace function private.xa_pct(_mode text, _units integer)
returns numeric language plpgsql stable security definer set search_path = ''
as $$
declare _curve jsonb := private.xa_cfg() -> (case when _mode = 'pickup' then 'pickup_curve' else 'dropoff_curve' end);
        _i int; _u0 numeric; _p0 numeric; _u1 numeric; _p1 numeric;
begin
  if _curve is null or jsonb_array_length(_curve) = 0 then raise exception 'agent_settings_missing' using errcode = 'P0001'; end if;
  if _units <= (_curve->0->>0)::numeric then return (_curve->0->>1)::numeric; end if;
  for _i in 1 .. jsonb_array_length(_curve) - 1 loop
    _u0 := (_curve->(_i-1)->>0)::numeric; _p0 := (_curve->(_i-1)->>1)::numeric;
    _u1 := (_curve->_i->>0)::numeric;     _p1 := (_curve->_i->>1)::numeric;
    if _units <= _u1 then return _p0 + (_p1 - _p0) * (_units - _u0) / (_u1 - _u0); end if;
  end loop;
  return (_curve->(jsonb_array_length(_curve)-1)->>1)::numeric;
end $$;

-- Naira paid when the target is hit, rounded to the nearest N100.
create or replace function private.xa_target_pay(_mode text, _units integer)
returns bigint language sql stable security definer set search_path = ''
as $$ select (round(_units * (private.xa_cfg()->>'reference_unit_kobo')::numeric * private.xa_pct(_mode, _units) / 100 / 10000) * 10000)::bigint $$;

create or replace function private.xa_valid_target(_units integer)
returns boolean language sql stable security definer set search_path = ''
as $$ select _units is not null and _units between (private.xa_cfg()->>'min_target')::int and (private.xa_cfg()->>'max_target')::int
                and _units % (private.xa_cfg()->>'target_step')::int = 0 $$;

create or replace function private.xa_new_code()
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare _alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; _c text; _i int;
begin
  loop
    _c := '';
    for _i in 1..6 loop _c := _c || substr(_alpha, 1 + floor(random() * length(_alpha))::int, 1); end loop;
    exit when not exists (select 1 from public.external_agents where code = _c);
  end loop;
  return _c;
end $$;

-- One email per address in a settings list (notify_admin / notify_desk).
create or replace function private.xa_notify(_list text, _heading text, _lines jsonb, _key text)
returns void language plpgsql security definer set search_path = ''
as $$
declare _e text;
begin
  for _e in select distinct lower(trim(x)) from jsonb_array_elements_text(coalesce(private.xa_cfg()->_list, '[]'::jsonb)) x where trim(x) like '%@%.%' loop
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (null, _e, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
              'cta_url', 'https://laundrypoint.app/admin/external-agents', 'cta_label', 'Open external agents'), _key || '-' || _e)
    on conflict (idempotency_key) do nothing;
  end loop;
end $$;

create or replace function private.xa_email_agent(_agent uuid, _heading text, _lines jsonb, _key text, _cta text default '/agent')
returns void language plpgsql security definer set search_path = ''
as $$
declare _p public.profiles;
begin
  select * into _p from public.profiles where id = _agent;
  insert into public.user_notifications (user_id, title, body, kind) values (_agent, left(_heading, 140), _lines->>1, 'agent');
  if _p.email is not null and _p.email not like '%.invalid' then
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (_agent, _p.email, 'custom_notice', jsonb_build_object('heading', left(_heading, 140), 'lines', _lines,
              'cta_url', 'https://laundrypoint.app' || _cta, 'cta_label', 'Open my agent page'), _key)
    on conflict (idempotency_key) do nothing;
  end if;
end $$;

-- private.naira(bigint) already exists (formats kobo as ₦20,000) and is reused here.

-- When an order counts for an agent: the client is theirs (link active when the order was created) and the order
-- is fully paid. Paid date = the last successful items payment.
create or replace function private.xa_paid_orders(_agent uuid, _from date, _to date)
returns table (order_id uuid, order_no bigint, customer_id uuid, paid_on date, units integer, revenue_kobo bigint)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.order_no, o.customer_id, x.paid_on,
         coalesce((select sum(oi.qty * coalesce(i.units, 1)) from public.order_items oi left join public.items i on i.id = oi.item_id
                    where oi.order_id = o.id and oi.removed_at is null), 0)::integer,
         greatest(0, o.items_total_kobo - o.discount_kobo)
    from public.client_attributions a
    join public.orders o on o.customer_id = a.customer_id
                        and o.created_at >= a.set_at
                        and o.created_at < a.set_at + make_interval(months => coalesce((private.xa_cfg()->>'link_months')::int, 12))
    cross join lateral (select (max(p.paid_at) at time zone 'Africa/Lagos')::date as paid_on
                          from public.payments p where p.order_id = o.id and p.purpose = 'items' and p.kind = 'payment' and p.status = 'success') x
   where a.agent_id = _agent and o.status <> 'cancelled'
     and o.items_total_kobo > 0 and private.items_due(o.id) <= 0
     and x.paid_on between _from and _to
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Public (signed out) information for the sign-up page
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.xa_public_info(_code text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _c jsonb := private.xa_cfg(); _ref text; _u int; _rows jsonb := '[]'::jsonb;
begin
  if _code is not null and _code ~ '^[A-Za-z0-9]{6}$' then
    select split_part(coalesce(p.full_name, ''), ' ', 1) into _ref from public.external_agents a join public.profiles p on p.id = a.user_id
     where a.code = upper(_code) and a.status = 'approved';
  end if;
  foreach _u in array array[150, 200, 300, 500, 750, 1000, 1500] loop
    _rows := _rows || jsonb_build_array(jsonb_build_object('units', _u,
      'dropoff_kobo', private.xa_target_pay('dropoff', _u), 'pickup_kobo', private.xa_target_pay('pickup', _u),
      'dropoff_pct', round(private.xa_pct('dropoff', _u), 1), 'pickup_pct', round(private.xa_pct('pickup', _u), 1)));
  end loop;
  return jsonb_build_object('referrer_first_name', _ref, 'tiers', _rows,
    'min_target', _c->'min_target', 'max_target', _c->'max_target', 'step', _c->'target_step',
    'min_pickup_pieces', _c->'min_pickup_pieces', 'miss_pct', _c->'miss_pct',
    'referral_bonus_kobo', _c->'referral_bonus_kobo', 'referral_share_pct', _c->'referral_share_pct', 'referral_share_months', _c->'referral_share_months',
    'terms_version', _c->'terms_version',
    'hub', (select jsonb_build_object('address', value->>'address', 'maps_url', value->>'maps_url') from public.settings where key = 'hub'),
    'contact_phone', (select value->>'phone' from public.settings where key = 'contact'));
end $$;

create or replace function public.xa_quote(_mode text, _units integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if _mode not in ('dropoff', 'pickup') or not private.xa_valid_target(_units) then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  return jsonb_build_object('pay_kobo', private.xa_target_pay(_mode, _units), 'pct', round(private.xa_pct(_mode, _units), 1));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Agent: apply, profile, target, bank
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.xa_apply(_mode text, _target integer, _address text, _area text,
  _bank_name text, _bank_account_number text, _bank_account_name text, _ref_code text, _terms_version text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _me uuid := auth.uid(); _p public.profiles; _ref uuid; _code text; _c jsonb := private.xa_cfg();
begin
  if _me is null then raise exception 'auth_required' using errcode = 'P0001'; end if;
  select * into _p from public.profiles where id = _me;
  if not found or coalesce(_p.status, 'active') <> 'active' then raise exception 'account_restricted' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = _me) then raise exception 'staff_cannot_apply' using errcode = 'P0001'; end if;
  if exists (select 1 from public.external_agents where user_id = _me) then raise exception 'already_applied' using errcode = 'P0001'; end if;
  if _p.phone is null or length(regexp_replace(_p.phone, '\D', '', 'g')) < 10 then raise exception 'phone_required' using errcode = 'P0001'; end if;
  if _mode not in ('dropoff', 'pickup') then raise exception 'invalid_mode' using errcode = 'P0001'; end if;
  if not private.xa_valid_target(_target) then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  if coalesce(_terms_version, '') <> (_c->>'terms_version') then raise exception 'terms_changed' using errcode = 'P0001'; end if;
  if _ref_code is not null and trim(_ref_code) <> '' then
    select user_id into _ref from public.external_agents where code = upper(trim(_ref_code)) and status = 'approved';
  end if;
  _code := private.xa_new_code();
  insert into public.external_agents (user_id, code, mode, target_units, address, area, bank_name, bank_account_number, bank_account_name, referred_by, terms_version)
  values (_me, _code, _mode, _target, trim(_address), nullif(trim(coalesce(_area, '')), ''), trim(_bank_name),
          regexp_replace(coalesce(_bank_account_number, ''), '\D', '', 'g'), trim(_bank_account_name), _ref, _c->>'terms_version');
  perform private.xa_notify('notify_admin', 'New external agent application: ' || coalesce(_p.full_name, 'agent'),
    jsonb_build_array(coalesce(_p.full_name, 'Someone') || ' applied to be an external agent.',
      'Phone: ' || coalesce(_p.phone, '-') || ' · Email: ' || coalesce(_p.email, '-'),
      'Mode: ' || case when _mode = 'dropoff' then 'drops off at the hub (must visit the hub once before approval)' else 'we pick up' end
        || ' · Weekly target: ' || _target || ' units (' || private.naira(private.xa_target_pay(_mode, _target)) || ' at target).',
      'Area: ' || coalesce(nullif(trim(coalesce(_area, '')), ''), '-') || ' · Address: ' || trim(_address),
      case when _ref is not null then 'Referred by: ' || coalesce((select full_name from public.profiles where id = _ref), 'an agent') else 'No referrer.' end,
      'Review and approve or reject the application.'), 'xa-apply-' || _me);
  perform private.xa_notify('notify_desk', 'New external agent application: ' || coalesce(_p.full_name, 'agent'),
    jsonb_build_array(coalesce(_p.full_name, 'Someone') || ' (' || coalesce(_p.phone, '-') || ') applied to be an external agent.',
      case when _mode = 'dropoff' then 'They will drop clothes off themselves, so they must visit the hub once. Mark the visit when they come.'
           else 'They chose pickup. Call them to confirm where they are.' end), 'xa-apply-desk-' || _me);
  return jsonb_build_object('ok', true, 'code', _code, 'status', 'pending');
end $$;

create or replace function public.xa_set_next_target(_units integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents;
begin
  select * into _a from public.external_agents where user_id = auth.uid() for update;
  if not found or _a.status <> 'approved' then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not private.xa_valid_target(_units) then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  update public.external_agents set next_target_units = case when _units = target_units then null else _units end, updated_at = now() where user_id = _a.user_id;
  return jsonb_build_object('ok', true, 'starts_on', date_trunc('week', private.today_lagos())::date + 7,
    'pay_kobo', private.xa_target_pay(_a.mode, _units));
end $$;

create or replace function public.xa_update_bank(_bank_name text, _bank_account_number text, _bank_account_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _acct text := regexp_replace(coalesce(_bank_account_number, ''), '\D', '', 'g');
begin
  select * into _a from public.external_agents where user_id = auth.uid() for update;
  if not found or _a.status in ('terminated', 'rejected') then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _acct !~ '^\d{10}$' then raise exception 'invalid_account_number' using errcode = 'P0001'; end if;
  update public.external_agents set bank_name = trim(_bank_name), bank_account_number = _acct, bank_account_name = trim(_bank_account_name), updated_at = now()
   where user_id = _a.user_id;
  perform private.xa_notify('notify_admin', 'External agent changed bank details',
    jsonb_build_array(coalesce((select full_name from public.profiles where id = _a.user_id), 'An agent') || ' changed their bank details.',
      'New: ' || trim(_bank_name) || ' · ' || _acct || ' · ' || trim(_bank_account_name),
      'Old: ' || _a.bank_name || ' · ' || _a.bank_account_number || ' · ' || _a.bank_account_name,
      'If you did not expect this, call the agent before paying.'), 'xa-bank-' || _a.user_id || '-' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true);
end $$;

-- Live figures for the agent's own dashboard.
create or replace function public.xa_me()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _a public.external_agents; _w date := date_trunc('week', private.today_lagos())::date; _units int; _rev bigint; _n int;
        _miss numeric := (private.xa_cfg()->>'miss_pct')::numeric; _bank jsonb; _cfg jsonb := private.xa_cfg();
begin
  select * into _a from public.external_agents where user_id = auth.uid();
  if not found then return null; end if;
  select coalesce(sum(units), 0), coalesce(sum(revenue_kobo), 0), count(*) into _units, _rev, _n from private.xa_paid_orders(_a.user_id, _w, _w + 6);
  select jsonb_build_object('bank_name', m.bank_name, 'account_number', m.account_number, 'account_name', m.account_name) into _bank
    from public.money_points m where m.account_number = (select value->>'bank_account_number' from public.settings where key = 'pay_later') and m.active limit 1;
  return jsonb_build_object(
    'status', _a.status, 'code', _a.code, 'mode', _a.mode, 'target_units', _a.target_units, 'next_target_units', _a.next_target_units,
    'target_pay_kobo', private.xa_target_pay(_a.mode, _a.target_units), 'target_pct', round(private.xa_pct(_a.mode, _a.target_units), 1),
    'next_target_pay_kobo', case when _a.next_target_units is null then null else private.xa_target_pay(_a.mode, _a.next_target_units) end,
    'address', _a.address, 'area', _a.area, 'bank_name', _a.bank_name, 'bank_account_number', _a.bank_account_number, 'bank_account_name', _a.bank_account_name,
    'hub_visited', _a.hub_visited_at is not null, 'approved_at', _a.approved_at, 'review_note', _a.review_note, 'created_at', _a.created_at,
    'week', jsonb_build_object('start', _w, 'end', _w + 6, 'days_left', (_w + 6) - private.today_lagos(), 'units', _units, 'revenue_kobo', _rev, 'orders', _n,
      'pay_if_missed_kobo', round(_rev * _miss / 100)::bigint),
    'unpaid', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_no', o.order_no, 'client', c.full_name, 'status', o.status,
                         'due_kobo', private.order_amount_due(o), 'units', (select coalesce(sum(oi.qty * coalesce(i.units, 1)), 0) from public.order_items oi left join public.items i on i.id = oi.item_id where oi.order_id = o.id and oi.removed_at is null))
                         order by o.created_at)
                         from public.client_attributions at join public.orders o on o.customer_id = at.customer_id and o.created_at >= at.set_at
                         join public.profiles c on c.id = o.customer_id
                        where at.agent_id = _a.user_id and o.status not in ('cancelled') and o.items_total_kobo > 0 and private.order_amount_due(o) > 0), '[]'::jsonb),
    'balance_kobo', coalesce((select sum(amount_kobo) from public.external_agent_ledger where agent_id = _a.user_id), 0),
    'min_withdrawal_kobo', (_cfg->>'min_withdrawal_kobo')::bigint,
    'pay_to', _bank,
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'status', r.status, 'joined', r.created_at,
                           'hits', (select count(*) from public.external_agent_weeks w where w.agent_id = r.user_id and w.hit),
                           'bonus_paid', exists (select 1 from public.external_agent_ledger l where l.agent_id = _a.user_id and l.kind = 'referral_bonus' and l.related_agent = r.user_id))
                           order by r.created_at desc)
                           from public.external_agents r join public.profiles p on p.id = r.user_id where r.referred_by = _a.user_id), '[]'::jsonb),
    'referred_by', (select split_part(coalesce(p.full_name, ''), ' ', 1) from public.profiles p where p.id = _a.referred_by),
    'referral_share_until', case when _a.referred_by is null or _a.approved_at is null then null
                                 else (_a.approved_at + make_interval(months => (_cfg->>'referral_share_months')::int))::date end,
    'rules', jsonb_build_object('miss_pct', _miss, 'min_pickup_pieces', _cfg->'min_pickup_pieces', 'referral_bonus_kobo', _cfg->'referral_bonus_kobo',
                                'referral_share_pct', _cfg->'referral_share_pct', 'referral_share_months', _cfg->'referral_share_months', 'link_months', _cfg->'link_months'));
end $$;

create or replace function public.xa_clients()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.xa_is_agent(auth.uid(), false) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.full_name, 'phone', c.phone,
            'email', case when c.email like '%.invalid' then null else c.email end, 'since', a.set_at,
            'link_ends', a.set_at + make_interval(months => (private.xa_cfg()->>'link_months')::int),
            'orders', (select count(*) from public.orders o where o.customer_id = c.id and o.status <> 'cancelled' and o.created_at >= a.set_at))
            order by c.full_name)
            from public.client_attributions a join public.profiles c on c.id = a.customer_id where a.agent_id = auth.uid()), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Agent: order lists (drafts), pickups, withdrawals
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.xa_draft_save(_draft uuid, _customer uuid, _items jsonb, _note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _d public.external_agent_drafts; _line jsonb; _clean jsonb := '[]'::jsonb; _pieces int := 0; _est bigint := 0; _it public.items; _q int; _seen uuid[] := '{}';
begin
  if not private.xa_is_agent(auth.uid()) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.client_attributions a where a.customer_id = _customer and a.agent_id = auth.uid()
                  and now() < a.set_at + make_interval(months => (private.xa_cfg()->>'link_months')::int)) then
    raise exception 'not_your_client' using errcode = 'P0001';
  end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then raise exception 'no_items' using errcode = 'P0001'; end if;
  if jsonb_array_length(_items) > 60 then raise exception 'too_many_items' using errcode = 'P0001'; end if;
  if length(coalesce(_note, '')) > 300 then raise exception 'notes_too_long' using errcode = 'P0001'; end if;
  for _line in select * from jsonb_array_elements(_items) loop
    select * into _it from public.items where id = (_line->>'item_id')::uuid and active;
    if not found then raise exception 'item_not_found' using errcode = 'P0001'; end if;
    if _it.id = any(_seen) then raise exception 'duplicate_item' using errcode = 'P0001'; end if;
    _seen := _seen || _it.id;
    _q := (_line->>'qty')::int;
    if _q is null or _q < 1 or _q > 500 then raise exception 'invalid_qty' using errcode = 'P0001'; end if;
    _clean := _clean || jsonb_build_array(jsonb_build_object('item_id', _it.id, 'name', _it.name, 'qty', _q, 'unit_kobo', _it.price_kobo, 'units', _it.units));
    _pieces := _pieces + _q; _est := _est + _q * _it.price_kobo;
  end loop;
  if _draft is null then
    insert into public.external_agent_drafts (agent_id, customer_id, items, pieces, est_kobo, note)
    values (auth.uid(), _customer, _clean, _pieces, _est, nullif(trim(coalesce(_note, '')), '')) returning * into _d;
  else
    update public.external_agent_drafts set customer_id = _customer, items = _clean, pieces = _pieces, est_kobo = _est,
           note = nullif(trim(coalesce(_note, '')), ''), updated_at = now()
     where id = _draft and agent_id = auth.uid() and status = 'draft' returning * into _d;
    if not found then raise exception 'draft_locked' using errcode = 'P0001'; end if;
  end if;
  return jsonb_build_object('id', _d.id, 'pieces', _d.pieces, 'est_kobo', _d.est_kobo);
end $$;

create or replace function public.xa_draft_submit(_draft uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _d public.external_agent_drafts; _a public.external_agents; _who text; _client text;
begin
  if not private.xa_is_agent(auth.uid()) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.external_agent_drafts set status = 'submitted', submitted_at = now(), updated_at = now()
   where id = _draft and agent_id = auth.uid() and status = 'draft' returning * into _d;
  if not found then raise exception 'draft_locked' using errcode = 'P0001'; end if;
  select * into _a from public.external_agents where user_id = auth.uid();
  select full_name into _who from public.profiles where id = _a.user_id;
  select full_name into _client from public.profiles where id = _d.customer_id;
  perform private.xa_notify('notify_desk', 'Agent order list to check: ' || coalesce(_who, 'agent') || ' · ' || _d.pieces || ' pieces',
    jsonb_build_array(coalesce(_who, 'An agent') || ' listed ' || _d.pieces || ' pieces for ' || coalesce(_client, 'a client') || ' (estimate ' || private.naira(_d.est_kobo) || ').',
      (select string_agg((x->>'qty') || ' x ' || (x->>'name'), ', ') from jsonb_array_elements(_d.items) x),
      case when _a.mode = 'dropoff' then 'The agent will bring the clothes to the hub.' else 'The agent will request a pickup once they have at least ' || (private.xa_cfg()->>'min_pickup_pieces') || ' pieces.' end,
      'When the clothes arrive, open Agent drop-offs, count them and correct anything that does not match.'), 'xa-draft-' || _d.id);
  perform private.xa_notify('notify_admin', 'Agent order list: ' || coalesce(_who, 'agent') || ' · ' || _d.pieces || ' pieces',
    jsonb_build_array(coalesce(_who, 'An agent') || ' listed ' || _d.pieces || ' pieces for ' || coalesce(_client, 'a client') || ' (estimate ' || private.naira(_d.est_kobo) || ').'), 'xa-draft-admin-' || _d.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.xa_draft_cancel(_draft uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.xa_is_agent(auth.uid(), false) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.external_agent_drafts set status = 'cancelled', pickup_id = null, updated_at = now()
   where id = _draft and agent_id = auth.uid() and status in ('draft', 'submitted');
  if not found then raise exception 'draft_locked' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.xa_request_pickup(_address text, _note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _pieces int; _min int := (private.xa_cfg()->>'min_pickup_pieces')::int; _id uuid; _who text; _phone text;
begin
  select * into _a from public.external_agents where user_id = auth.uid();
  if not found or _a.status <> 'approved' then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _a.mode <> 'pickup' then raise exception 'dropoff_agent' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('xa_pickup:' || _a.user_id::text, 0));
  if exists (select 1 from public.external_agent_pickups where agent_id = _a.user_id and status = 'requested') then raise exception 'pickup_already_requested' using errcode = 'P0001'; end if;
  select coalesce(sum(pieces), 0) into _pieces from public.external_agent_drafts where agent_id = _a.user_id and status = 'submitted' and pickup_id is null;
  if _pieces < _min then raise exception 'pickup_minimum' using errcode = 'P0001'; end if;
  insert into public.external_agent_pickups (agent_id, pieces, address, note)
  values (_a.user_id, _pieces, coalesce(nullif(trim(coalesce(_address, '')), ''), _a.address), nullif(trim(coalesce(_note, '')), '')) returning id into _id;
  update public.external_agent_drafts set pickup_id = _id, updated_at = now() where agent_id = _a.user_id and status = 'submitted' and pickup_id is null;
  select full_name, phone into _who, _phone from public.profiles where id = _a.user_id;
  perform private.xa_notify('notify_admin', 'Agent pickup request: ' || coalesce(_who, 'agent') || ' · ' || _pieces || ' pieces',
    jsonb_build_array(coalesce(_who, 'An agent') || ' (' || coalesce(_phone, '-') || ') asked for a pickup of ' || _pieces || ' pieces.',
      'Address: ' || coalesce(nullif(trim(coalesce(_address, '')), ''), _a.address), coalesce('Note: ' || nullif(trim(coalesce(_note, '')), ''), 'No note.'),
      'Send a rider and mark the pickup done in Agent drop-offs.'), 'xa-pickup-' || _id);
  perform private.xa_notify('notify_desk', 'Agent pickup request: ' || coalesce(_who, 'agent') || ' · ' || _pieces || ' pieces',
    jsonb_build_array(coalesce(_who, 'An agent') || ' (' || coalesce(_phone, '-') || ') asked for a pickup of ' || _pieces || ' pieces.',
      'Address: ' || coalesce(nullif(trim(coalesce(_address, '')), ''), _a.address)), 'xa-pickup-desk-' || _id);
  return jsonb_build_object('ok', true, 'pieces', _pieces);
end $$;

create or replace function public.xa_request_withdrawal()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _bal bigint; _id uuid; _who text;
begin
  select * into _a from public.external_agents where user_id = auth.uid();
  if not found or _a.status not in ('approved', 'suspended') then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('xa_wallet:' || _a.user_id::text, 0));
  select coalesce(sum(amount_kobo), 0) into _bal from public.external_agent_ledger where agent_id = _a.user_id;
  if _bal < (private.xa_cfg()->>'min_withdrawal_kobo')::bigint then raise exception 'below_minimum' using errcode = 'P0001'; end if;
  insert into public.external_agent_payouts (agent_id, kind, amount_kobo) values (_a.user_id, 'withdrawal', _bal) returning id into _id;
  insert into public.external_agent_ledger (agent_id, kind, amount_kobo, payout_id, note) values (_a.user_id, 'payout', -_bal, _id, 'Withdrawal requested');
  select full_name into _who from public.profiles where id = _a.user_id;
  perform private.xa_notify('notify_admin', 'Agent withdrawal to pay: ' || coalesce(_who, 'agent') || ' · ' || private.naira(_bal),
    jsonb_build_array(coalesce(_who, 'An agent') || ' asked to withdraw ' || private.naira(_bal) || ' (referral earnings).',
      'Pay to: ' || _a.bank_name || ' · ' || _a.bank_account_number || ' · ' || _a.bank_account_name,
      'After paying, mark it paid in External agents > Payouts.'), 'xa-withdraw-' || _id);
  return jsonb_build_object('ok', true, 'amount_kobo', _bal);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Desk (Bliss): queue, receive, pickups, hub visit
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.desk_xa_queue()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_shift_manager() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'agent', ap.full_name, 'agent_phone', ap.phone, 'mode', a.mode,
                'client', cp.full_name, 'client_phone', cp.phone, 'items', d.items, 'pieces', d.pieces, 'est_kobo', d.est_kobo, 'note', d.note,
                'submitted_at', d.submitted_at, 'pickup_id', d.pickup_id) order by d.submitted_at)
              from public.external_agent_drafts d join public.external_agents a on a.user_id = d.agent_id
              join public.profiles ap on ap.id = d.agent_id join public.profiles cp on cp.id = d.customer_id
             where d.status = 'submitted'), '[]'::jsonb),
    'pickups', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'agent', ap.full_name, 'agent_phone', ap.phone, 'pieces', k.pieces,
                'address', k.address, 'note', k.note, 'requested_at', k.requested_at) order by k.requested_at)
              from public.external_agent_pickups k join public.profiles ap on ap.id = k.agent_id where k.status = 'requested'), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'agent', ap.full_name, 'client', cp.full_name, 'pieces', d.pieces,
                'order_id', d.order_id, 'order_no', o.order_no, 'received_at', d.received_at) order by d.received_at desc)
              from (select * from public.external_agent_drafts where status = 'received' order by received_at desc limit 15) d
              join public.profiles ap on ap.id = d.agent_id join public.profiles cp on cp.id = d.customer_id left join public.orders o on o.id = d.order_id), '[]'::jsonb));
end $$;

-- Clothes from an agent arrived: open a walk-in order for the client with the agent's list, then count as usual.
create or replace function public.desk_xa_receive(_draft uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare _d public.external_agent_drafts; _order uuid; _line jsonb; _who text;
begin
  if not private.is_shift_manager() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _d from public.external_agent_drafts where id = _draft for update;
  if not found or _d.status <> 'submitted' then raise exception 'draft_locked' using errcode = 'P0001'; end if;
  select full_name into _who from public.profiles where id = _d.agent_id;
  _order := public.desk_create_walkin_order(_d.customer_id, left('From external agent ' || coalesce(_who, '') || coalesce('. ' || _d.note, ''), 500));
  for _line in select * from jsonb_array_elements(_d.items) loop
    if exists (select 1 from public.items where id = (_line->>'item_id')::uuid and active) then
      perform public.desk_set_item(_order, (_line->>'item_id')::uuid, (_line->>'qty')::int, 'dry_clean');
    end if;
  end loop;
  update public.external_agent_drafts set status = 'received', order_id = _order, received_at = now(), received_by = auth.uid(), updated_at = now() where id = _d.id;
  if _d.pickup_id is not null and not exists (select 1 from public.external_agent_drafts where pickup_id = _d.pickup_id and status = 'submitted') then
    update public.external_agent_pickups set status = 'done', handled_at = now(), handled_by = auth.uid() where id = _d.pickup_id and status = 'requested';
  end if;
  return _order;
end $$;

create or replace function public.desk_xa_pickup_done(_pickup uuid, _cancel boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_shift_manager() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.external_agent_pickups set status = case when _cancel then 'cancelled' else 'done' end, handled_at = now(), handled_by = auth.uid()
   where id = _pickup and status = 'requested';
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if _cancel then update public.external_agent_drafts set pickup_id = null, updated_at = now() where pickup_id = _pickup and status = 'submitted'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Tell the agent what happened to their order: counted (with any change), ready (bill and where to pay), delivered.
create or replace function private.xa_order_updates()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare _d public.external_agent_drafts; _client text; _counted int; _due bigint; _bank jsonb; _changes text;
begin
  if new.status is not distinct from old.status then return null; end if;
  select * into _d from public.external_agent_drafts where order_id = new.id;
  if not found then return null; end if;
  select full_name into _client from public.profiles where id = new.customer_id;
  if new.status = 'counted' then
    select coalesce(sum(qty), 0) into _counted from public.order_items where order_id = new.id and removed_at is null;
    select string_agg(x.name || ': you listed ' || x.listed || ', we counted ' || x.counted, '; ') into _changes from (
      select coalesce(l.name, i.name) as name, coalesce(l.qty, 0) as listed, coalesce(c.qty, 0) as counted
        from (select (e->>'item_id')::uuid item_id, e->>'name' name, (e->>'qty')::int qty from jsonb_array_elements(_d.items) e) l
        full join (select item_id, sum(qty)::int qty from public.order_items where order_id = new.id and removed_at is null group by item_id) c on c.item_id = l.item_id
        left join public.items i on i.id = coalesce(l.item_id, c.item_id)
       where coalesce(l.qty, 0) <> coalesce(c.qty, 0)) x;
    perform private.xa_email_agent(_d.agent_id, 'Order #' || new.order_no || ' counted: ' || _counted || ' pieces',
      jsonb_build_array('We counted the clothes for ' || coalesce(_client, 'your client') || ' (order #' || new.order_no || ').',
        'You listed ' || _d.pieces || ' pieces and we counted ' || _counted || '.',
        coalesce('Changes: ' || _changes || '.', 'Everything matched your list.'),
        'Bill: ' || private.naira(private.bill_total(new.id)) || '. The clothes count towards your target once the client has paid.'),
      'xa-counted-' || new.id);
  elsif new.status = 'ready' then
    _due := private.order_amount_due(new);
    select jsonb_build_object('bank_name', m.bank_name, 'account_number', m.account_number, 'account_name', m.account_name) into _bank
      from public.money_points m where m.account_number = (select value->>'bank_account_number' from public.settings where key = 'pay_later') and m.active limit 1;
    perform private.xa_email_agent(_d.agent_id, 'Order #' || new.order_no || ' is ready' || case when _due > 0 then ': ' || private.naira(_due) || ' to pay' else '' end,
      jsonb_build_array('The clothes for ' || coalesce(_client, 'your client') || ' (order #' || new.order_no || ') are clean and ready.',
        case when _due > 0 then 'Amount to pay: ' || private.naira(_due) || '. We release the clothes once it is paid.' else 'This order is fully paid.' end,
        case when _due > 0 and _bank is not null then 'Pay by transfer to ' || coalesce(_bank->>'bank_name', '') || ', ' || coalesce(_bank->>'account_number', '') || ', ' || coalesce(_bank->>'account_name', '') || '. Use order #' || new.order_no || ' as the narration.' else '' end),
      'xa-ready-' || new.id);
  elsif new.status = 'delivered' then
    perform private.xa_email_agent(_d.agent_id, 'Order #' || new.order_no || ' delivered',
      jsonb_build_array('Order #' || new.order_no || ' for ' || coalesce(_client, 'your client') || ' has been handed over. Thank you.',
        'It counts towards your weekly target in the week it was fully paid.'), 'xa-delivered-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'xa_order_updates failed: %', sqlerrm;
  return null;
end $$;
drop trigger if exists orders_external_agent_updates on public.orders;
create trigger orders_external_agent_updates after update of status on public.orders for each row execute function private.xa_order_updates();

-- ---------------------------------------------------------------------------------------------------------------
-- Admin: applications, approval, hub visit, status, payouts
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.admin_xa_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _w date := date_trunc('week', private.today_lagos())::date;
begin
  if not (private.is_admin() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object('week_start', _w,
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id, 'name', p.full_name, 'phone', p.phone, 'email', p.email, 'code', a.code,
        'status', a.status, 'mode', a.mode, 'target_units', a.target_units, 'next_target_units', a.next_target_units,
        'target_pay_kobo', private.xa_target_pay(a.mode, a.target_units), 'address', a.address, 'area', a.area,
        'bank', a.bank_name || ' · ' || a.bank_account_number || ' · ' || a.bank_account_name,
        'hub_visited_at', a.hub_visited_at, 'approved_at', a.approved_at, 'created_at', a.created_at, 'review_note', a.review_note,
        'referred_by', (select full_name from public.profiles where id = a.referred_by),
        'clients', (select count(*) from public.client_attributions c where c.agent_id = a.user_id),
        'week_units', (select coalesce(sum(units), 0) from private.xa_paid_orders(a.user_id, _w, _w + 6)),
        'week_revenue_kobo', (select coalesce(sum(revenue_kobo), 0) from private.xa_paid_orders(a.user_id, _w, _w + 6)))
        order by (a.status = 'pending') desc, a.created_at desc)
      from public.external_agents a join public.profiles p on p.id = a.user_id), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'agent', p.full_name, 'kind', x.kind, 'week_start', x.week_start, 'amount_kobo', x.amount_kobo,
        'status', x.status, 'requested_at', x.requested_at, 'paid_at', x.paid_at, 'reference', x.reference,
        'bank', a.bank_name || ' · ' || a.bank_account_number || ' · ' || a.bank_account_name) order by (x.status = 'due') desc, x.requested_at desc)
      from (select * from public.external_agent_payouts order by requested_at desc limit 200) x
      join public.external_agents a on a.user_id = x.agent_id join public.profiles p on p.id = x.agent_id), '[]'::jsonb),
    'can_admin', private.is_admin());
end $$;

create or replace function public.admin_xa_hub_visit(_agent uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.is_admin() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.external_agents set hub_visited_at = coalesce(hub_visited_at, now()), hub_visit_by = coalesce(hub_visit_by, auth.uid()), updated_at = now() where user_id = _agent;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_xa_review(_agent uuid, _decision text, _note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _n text := nullif(trim(coalesce(_note, '')), ''); _new text;
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _a from public.external_agents where user_id = _agent for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  _new := case _decision when 'approve' then 'approved' when 'reject' then 'rejected' when 'suspend' then 'suspended' when 'terminate' then 'terminated' when 'reinstate' then 'approved' else null end;
  if _new is null then raise exception 'invalid_step' using errcode = 'P0001'; end if;
  if _decision = 'approve' and _a.status <> 'pending' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _decision = 'approve' and _a.mode = 'dropoff' and _a.hub_visited_at is null then raise exception 'hub_visit_required' using errcode = 'P0001'; end if;
  if _decision = 'reinstate' and _a.status <> 'suspended' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _decision in ('reject', 'suspend', 'terminate') and (_n is null or length(_n) < 3) then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update public.external_agents set status = _new, review_note = coalesce(_n, review_note), reviewed_by = auth.uid(),
         approved_at = case when _decision = 'approve' then now() else approved_at end, updated_at = now()
   where user_id = _agent;
  perform private.xa_email_agent(_agent,
    case _new when 'approved' then 'You are now a LaundryPoint agent' when 'rejected' then 'Your LaundryPoint agent application'
              when 'suspended' then 'Your LaundryPoint agent account is on hold' else 'Your LaundryPoint agent account has ended' end,
    case _new when 'approved' then jsonb_build_array('Welcome! Your agent account is approved.',
                'Your weekly target is ' || _a.target_units || ' units: hit it and you earn ' || private.naira(private.xa_target_pay(_a.mode, _a.target_units)) || ' for the week.',
                'Register your clients and list their clothes from your agent page. Share your link to invite other agents: laundrypoint.app/a/' || _a.code,
                'Remember: never charge clients more than our prices.')
              else jsonb_build_array(coalesce('Reason: ' || _n, 'Please contact us for details.'), 'Questions? Call 09132584627.') end,
    'xa-review-' || _agent || '-' || _new || '-' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'status', _new);
end $$;

create or replace function public.admin_xa_mark_paid(_payout uuid, _reference text, _cancel boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _x public.external_agent_payouts; _r text := nullif(trim(coalesce(_reference, '')), '');
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _x from public.external_agent_payouts where id = _payout for update;
  if not found or _x.status <> 'due' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _r is null or length(_r) < 3 then raise exception 'reference_required' using errcode = 'P0001'; end if;
  if _cancel then
    update public.external_agent_payouts set status = 'cancelled', paid_by = auth.uid(), paid_at = now(), reference = left(_r, 120) where id = _x.id;
    insert into public.external_agent_ledger (agent_id, kind, amount_kobo, payout_id, note) values (_x.agent_id, 'payout_cancelled', _x.amount_kobo, _x.id, left('Payout cancelled: ' || _r, 200));
  else
    update public.external_agent_payouts set status = 'paid', paid_by = auth.uid(), paid_at = now(), reference = left(_r, 120) where id = _x.id;
    perform private.xa_email_agent(_x.agent_id, 'You have been paid ' || private.naira(_x.amount_kobo),
      jsonb_build_array('We have sent you ' || private.naira(_x.amount_kobo) || case when _x.kind = 'weekly' then ' for the week of ' || to_char(_x.week_start, 'FMDD Mon YYYY') else ' (withdrawal)' end || '.',
        'Payment reference: ' || _r || '.', 'Thank you for growing LaundryPoint with us.'), 'xa-paid-' || _x.id, '/agent/payouts');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Weekly close (Monday, for the week just ended) and reminders
-- ---------------------------------------------------------------------------------------------------------------
create or replace function private.xa_close_week(_w date)
returns integer language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _units int; _rev bigint; _n int; _hit boolean; _tp bigint; _gross bigint; _share bigint; _net bigint;
        _c jsonb := private.xa_cfg(); _done int := 0; _pid uuid; _who text; _hits int;
begin
  if _w <> date_trunc('week', _w)::date then raise exception 'not_a_monday' using errcode = 'P0001'; end if;
  if _w + 6 >= private.today_lagos() then raise exception 'week_not_over' using errcode = 'P0001'; end if;
  for _a in select * from public.external_agents a
             where a.status in ('approved', 'suspended') and a.approved_at is not null
               and (a.approved_at at time zone 'Africa/Lagos')::date <= _w + 6
               and not exists (select 1 from public.external_agent_weeks w where w.agent_id = a.user_id and w.week_start = _w)
             for update
  loop
    select coalesce(sum(units), 0), coalesce(sum(revenue_kobo), 0), count(*) into _units, _rev, _n from private.xa_paid_orders(_a.user_id, _w, _w + 6);
    _tp := private.xa_target_pay(_a.mode, _a.target_units);
    _hit := _units >= _a.target_units;
    _gross := case when _hit then _tp else round(_rev * (_c->>'miss_pct')::numeric / 100)::bigint end;
    _share := 0;
    if _hit and _a.referred_by is not null and _w < (_a.approved_at at time zone 'Africa/Lagos')::date + make_interval(months => (_c->>'referral_share_months')::int) then
      _share := round(_gross * (_c->>'referral_share_pct')::numeric / 100)::bigint;
    end if;
    _net := _gross - _share;
    insert into public.external_agent_weeks (agent_id, week_start, mode, target_units, target_pay_kobo, units, revenue_kobo, orders, hit, gross_kobo, referral_share_kobo, net_kobo)
    values (_a.user_id, _w, _a.mode, _a.target_units, _tp, _units, _rev, _n, _hit, _gross, _share, _net);
    if _net > 0 then
      insert into public.external_agent_ledger (agent_id, kind, amount_kobo, week_start, note)
      values (_a.user_id, 'weekly_pay', _gross, _w, case when _hit then 'Target hit: ' || _units || ' of ' || _a.target_units || ' units'
                                                       else 'Target missed: ' || _units || ' of ' || _a.target_units || ' units, ' || (_c->>'miss_pct') || '% of ' || private.naira(_rev) end);
      if _share > 0 then
        insert into public.external_agent_ledger (agent_id, kind, amount_kobo, week_start, related_agent, note)
        values (_a.user_id, 'referral_share_out', -_share, _w, _a.referred_by, (_c->>'referral_share_pct') || '% to the agent who referred you');
        insert into public.external_agent_ledger (agent_id, kind, amount_kobo, week_start, related_agent, note)
        values (_a.referred_by, 'referral_share_in', _share, _w, _a.user_id, (_c->>'referral_share_pct') || '% of ' || coalesce((select full_name from public.profiles where id = _a.user_id), 'your referral') || '''s pay');
      end if;
      insert into public.external_agent_payouts (agent_id, kind, week_start, amount_kobo) values (_a.user_id, 'weekly', _w, _net) returning id into _pid;
      insert into public.external_agent_ledger (agent_id, kind, amount_kobo, week_start, payout_id, note) values (_a.user_id, 'payout', -_net, _w, _pid, 'Weekly pay due');
      select full_name into _who from public.profiles where id = _a.user_id;
      perform private.xa_notify('notify_admin', 'Agent pay due: ' || coalesce(_who, 'agent') || ' · ' || private.naira(_net),
        jsonb_build_array('Week of ' || to_char(_w, 'FMDD Mon YYYY') || ': ' || coalesce(_who, 'agent') || ' brought ' || _units || ' of ' || _a.target_units || ' units (' || case when _hit then 'target hit' else 'target missed' end || ').',
          'Pay ' || private.naira(_net) || case when _share > 0 then ' (' || private.naira(_gross) || ' less ' || private.naira(_share) || ' referral share)' else '' end || '.',
          'Pay to: ' || _a.bank_name || ' · ' || _a.bank_account_number || ' · ' || _a.bank_account_name,
          'After paying, mark it paid in External agents > Payouts.'), 'xa-due-' || _pid);
    end if;
    perform private.xa_email_agent(_a.user_id, case when _hit then 'Target hit! You earned ' || private.naira(_net) else 'Your week: ' || _units || ' of ' || _a.target_units || ' units' end,
      jsonb_build_array('Week of ' || to_char(_w, 'FMDD Mon YYYY') || ': your clients paid for ' || _units || ' units (' || private.naira(_rev) || ').',
        case when _hit then 'You hit your target of ' || _a.target_units || '. You earn ' || private.naira(_gross) || case when _share > 0 then ', less ' || private.naira(_share) || ' referral share: ' || private.naira(_net) else '' end || '.'
             else 'You missed your target of ' || _a.target_units || ', so you earn ' || (_c->>'miss_pct') || '% of what your clients paid: ' || private.naira(_net) || '.' end,
        case when _net > 0 then 'We will send it to ' || _a.bank_name || ' ' || _a.bank_account_number || ' and email you when it is paid.' else 'Bring in more clients this week to earn.' end,
        case when _hit and _units >= _a.target_units * 1.2 then 'You are doing great. Consider raising your target for next week to earn more.' else '' end),
      'xa-week-' || _a.user_id || '-' || _w, '/agent/payouts');
    -- Referral bonus: once, when the referred agent hits target for the Nth time.
    if _hit and _a.referred_by is not null then
      select count(*) into _hits from public.external_agent_weeks where agent_id = _a.user_id and hit;
      if _hits >= (_c->>'referral_bonus_hits')::int
         and exists (select 1 from public.external_agents r where r.user_id = _a.referred_by and r.status in ('approved', 'suspended')) then
        insert into public.external_agent_ledger (agent_id, kind, amount_kobo, week_start, related_agent, note)
        values (_a.referred_by, 'referral_bonus', (_c->>'referral_bonus_kobo')::bigint, _w, _a.user_id,
                'Bonus: ' || coalesce((select full_name from public.profiles where id = _a.user_id), 'your referral') || ' hit target ' || _hits || ' times')
        on conflict do nothing;
      end if;
    end if;
    -- The new target starts this Monday.
    update public.external_agents set target_units = coalesce(next_target_units, target_units), next_target_units = null, updated_at = now() where user_id = _a.user_id;
    _done := _done + 1;
  end loop;
  return _done;
end $$;

create or replace function public.xa_weekly_close()
returns integer language plpgsql security definer set search_path = ''
as $$ begin return private.xa_close_week(date_trunc('week', private.today_lagos())::date - 7); end $$;

create or replace function public.xa_send_reminders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare _a public.external_agents; _w date := date_trunc('week', private.today_lagos())::date; _units int; _left int; _n int := 0;
begin
  _left := (_w + 6) - private.today_lagos();
  for _a in select * from public.external_agents where status = 'approved' loop
    select coalesce(sum(units), 0) into _units from private.xa_paid_orders(_a.user_id, _w, _w + 6);
    perform private.xa_email_agent(_a.user_id,
      case when _units >= _a.target_units then 'Target reached this week!' else _units || ' of ' || _a.target_units || ' units · ' || _left || ' day' || case when _left = 1 then '' else 's' end || ' left' end,
      case when _units >= _a.target_units then jsonb_build_array('Well done: your clients have paid for ' || _units || ' units this week.',
             'You are doing great. Consider raising your target for next week so you earn more.', 'Change it from your agent page; it starts next Monday.')
           else jsonb_build_array('Your clients have paid for ' || _units || ' of your ' || _a.target_units || ' units this week. ' || _left || ' day' || case when _left = 1 then '' else 's' end || ' left.',
             'Remember: if you miss the target you earn only ' || (private.xa_cfg()->>'miss_pct') || '% of what your clients paid.',
             'Ideas: share your LaundryPoint sticker or flyer with your photo and phone number, tell everyone in your building, remind people about curtains and duvets (they count as 2), and follow up clients who have not paid.') end,
      'xa-remind-' || _a.user_id || '-' || private.today_lagos());
    _n := _n + 1;
  end loop;
  return _n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- External agents can be named as "who brought this client" at the desk too
-- ---------------------------------------------------------------------------------------------------------------
create or replace function private.is_field_agent(_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
                  where r.user_id = _user and r.role in ('delivery_agent', 'commission_agent') and coalesce(p.status, 'active') = 'active')
      or private.xa_is_agent(_user, true)
$$;

create or replace function public.desk_agent_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (private.is_money_staff() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'kind', 'staff') x
        from public.profiles p
       where coalesce(p.status, 'active') = 'active'
         and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('delivery_agent', 'commission_agent'))
      union all
      select jsonb_build_object('id', p.id, 'name', p.full_name || ' (external agent)', 'phone', p.phone, 'kind', 'external')
        from public.external_agents a join public.profiles p on p.id = a.user_id
       where a.status = 'approved' and coalesce(p.status, 'active') = 'active') s), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['private.xa_cfg()','private.xa_is_agent(uuid,boolean)','private.xa_pct(text,integer)','private.xa_target_pay(text,integer)',
    'private.xa_valid_target(integer)','private.xa_new_code()','private.xa_notify(text,text,jsonb,text)','private.xa_email_agent(uuid,text,jsonb,text,text)',
    'private.xa_paid_orders(uuid,date,date)','private.xa_order_updates()','private.xa_close_week(date)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.xa_weekly_close()','public.xa_send_reminders()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.xa_public_info(text)','public.xa_quote(text,integer)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['public.xa_apply(text,integer,text,text,text,text,text,text,text)','public.xa_set_next_target(integer)',
    'public.xa_update_bank(text,text,text)','public.xa_me()','public.xa_clients()','public.xa_draft_save(uuid,uuid,jsonb,text)',
    'public.xa_draft_submit(uuid)','public.xa_draft_cancel(uuid)','public.xa_request_pickup(text,text)','public.xa_request_withdrawal()',
    'public.desk_xa_queue()','public.desk_xa_receive(uuid)','public.desk_xa_pickup_done(uuid,boolean)',
    'public.admin_xa_overview()','public.admin_xa_hub_visit(uuid)','public.admin_xa_review(uuid,text,text)','public.admin_xa_mark_paid(uuid,text,boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Monday 00:20 Lagos: close last week. Friday 09:10 and Saturday 16:10 Lagos: progress reminders.
select cron.schedule('external-agents-weekly-close', '20 23 * * 0', 'select public.xa_weekly_close()');
select cron.schedule('external-agents-reminders', '10 8 * * 5', 'select public.xa_send_reminders()');
select cron.schedule('external-agents-reminders-sat', '10 15 * * 6', 'select public.xa_send_reminders()');

-- The agent's own order lists with the linked order's number, status, bill and what is still unpaid.
create or replace function public.xa_drafts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.xa_is_agent(auth.uid(), false) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'client', c.full_name, 'items', d.items, 'pieces', d.pieces, 'est_kobo', d.est_kobo,
            'status', d.status, 'note', d.note, 'pickup_requested', d.pickup_id is not null, 'submitted_at', d.submitted_at, 'created_at', d.created_at,
            'order_no', o.order_no, 'order_status', o.status,
            'counted', (select coalesce(sum(oi.qty), 0) from public.order_items oi where oi.order_id = o.id and oi.removed_at is null),
            'bill_kobo', case when o.id is null then null else private.bill_total(o.id) end,
            'due_kobo', case when o.id is null then null else private.order_amount_due(o) end) order by d.created_at desc)
          from (select * from public.external_agent_drafts where agent_id = auth.uid() and status <> 'cancelled' order by created_at desc limit 60) d
          join public.profiles c on c.id = d.customer_id
          left join public.orders o on o.id = d.order_id), '[]'::jsonb);
end $$;
revoke all on function public.xa_drafts() from public, anon;
grant execute on function public.xa_drafts() to authenticated;
