-- Who brought each client. Every new client added at the desk must name the agent who brought them, or record
-- that nobody did. This is the link the agent programme pays on (one year from the date it was recorded).
-- Only staff functions write it; once set, only the super admin can change it, and every change is audited.

create table if not exists public.client_attributions (
  customer_id uuid primary key references public.profiles(id) on delete cascade,
  agent_id uuid references public.profiles(id) on delete restrict,          -- null = came by themselves
  source text not null check (source in ('desk', 'agent_quick_order', 'admin_change')),
  set_at timestamptz not null default now(),
  set_by uuid references public.profiles(id) on delete set null,
  note text check (note is null or length(note) <= 200)
);
alter table public.client_attributions enable row level security;   -- no policies: functions only
revoke all on table public.client_attributions from anon, authenticated;
create index if not exists client_attributions_agent_idx on public.client_attributions(agent_id) where agent_id is not null;

drop trigger if exists client_attributions_audit on public.client_attributions;
create trigger client_attributions_audit after insert or update or delete on public.client_attributions
  for each row execute function private.audit_row();

-- Agents a desk can choose from: active delivery and commission agents.
create or replace function public.desk_agent_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (private.is_money_staff() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
                                   'roles', (select jsonb_agg(r.role::text) from public.user_roles r where r.user_id = p.id)) order by p.full_name)
                     from public.profiles p
                    where coalesce(p.status, 'active') = 'active'
                      and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('delivery_agent', 'commission_agent'))), '[]'::jsonb);
end $$;

create or replace function private.is_field_agent(_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
                  where r.user_id = _user and r.role in ('delivery_agent', 'commission_agent') and coalesce(p.status, 'active') = 'active')
$$;

-- The desk records who brought a client. _none = true means the client came by themselves.
create or replace function public.desk_set_client_agent(_customer uuid, _agent uuid, _none boolean, _note text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _existing public.client_attributions; _n text := nullif(trim(coalesce(_note, '')), '');
begin
  if not (private.is_money_staff() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.profiles where id = _customer) then raise exception 'customer_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = _customer) then raise exception 'customer_is_staff' using errcode = 'P0001'; end if;
  if coalesce(_none, false) = (_agent is not null) then raise exception 'choose_agent_or_none' using errcode = 'P0001'; end if;
  if _agent is not null and (_agent = _customer or not private.is_field_agent(_agent)) then raise exception 'agent_not_found' using errcode = 'P0001'; end if;
  if length(coalesce(_n, '')) > 200 then raise exception 'note_too_long' using errcode = 'P0001'; end if;

  select * into _existing from public.client_attributions where customer_id = _customer for update;
  if found then
    if _existing.agent_id is not distinct from _agent then return jsonb_build_object('ok', true, 'unchanged', true); end if;
    if not private.is_super_admin() then raise exception 'client_agent_already_set' using errcode = 'P0001'; end if;
    if _n is null or length(_n) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
    update public.client_attributions set agent_id = _agent, source = 'admin_change', set_at = now(), set_by = auth.uid(), note = _n
     where customer_id = _customer;
  else
    insert into public.client_attributions (customer_id, agent_id, source, set_by, note) values (_customer, _agent, 'desk', auth.uid(), _n);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- What the desk sees about a client's agent.
create or replace function public.client_agent(_customer uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _a public.client_attributions;
begin
  if not (private.is_money_staff() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _a from public.client_attributions where customer_id = _customer;
  if not found then return jsonb_build_object('set', false); end if;
  return jsonb_build_object('set', true, 'agent_id', _a.agent_id, 'set_at', _a.set_at, 'source', _a.source,
    'agent_name', (select full_name from public.profiles where id = _a.agent_id),
    'set_by_name', (select full_name from public.profiles where id = _a.set_by),
    'link_ends', case when _a.agent_id is null then null else _a.set_at + interval '1 year' end);
end $$;

-- An agent who has just created a NEW client on a quick order is recorded as the one who brought them.
-- Only for clients created in the last 30 minutes with no record yet, so agents cannot claim existing clients.
create or replace function public.agent_claim_new_client(_customer uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_field_agent(auth.uid()) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = _customer) then return false; end if;
  if not exists (select 1 from public.profiles where id = _customer and created_at > now() - interval '30 minutes') then return false; end if;
  insert into public.client_attributions (customer_id, agent_id, source, set_by) values (_customer, auth.uid(), 'agent_quick_order', auth.uid())
  on conflict (customer_id) do nothing;
  return found;
end $$;

revoke all on function private.is_field_agent(uuid) from public, anon, authenticated;
revoke all on function public.desk_agent_list() from public, anon;
revoke all on function public.desk_set_client_agent(uuid, uuid, boolean, text) from public, anon;
revoke all on function public.client_agent(uuid) from public, anon;
revoke all on function public.agent_claim_new_client(uuid) from public, anon;
grant execute on function public.desk_agent_list() to authenticated;
grant execute on function public.desk_set_client_agent(uuid, uuid, boolean, text) to authenticated;
grant execute on function public.client_agent(uuid) to authenticated;
grant execute on function public.agent_claim_new_client(uuid) to authenticated;
