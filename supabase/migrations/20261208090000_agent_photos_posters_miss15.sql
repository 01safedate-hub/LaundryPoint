-- External agents (owner, 8 Dec 2026):
--   * Missed-target pay goes from 10% to 15% of what their clients paid (same as in-house delivery agents).
--   * After approval the agent uploads a profile photo; admin uses it to design their marketing poster and uploads the poster
--     for the agent to download and print.
update public.settings set value = jsonb_set(value, '{miss_pct}', '15'::jsonb) where key = 'external_agents';

alter table public.external_agents
  add column if not exists photo_path text check (photo_path is null or length(photo_path) <= 200),
  add column if not exists photo_at timestamptz,
  add column if not exists poster_path text check (poster_path is null or length(poster_path) <= 200),
  add column if not exists poster_at timestamptz;

-- Agents must not edit their own row directly: photo and poster are set only through the functions below.
revoke update on table public.external_agents from authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agent-media', 'agent-media', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Paths: <agent id>/photo-<uuid>.<ext> (the agent) and <agent id>/poster-<uuid>.<ext> (admin).
drop policy if exists agent_media_insert on storage.objects;
create policy agent_media_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'agent-media' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and storage.filename(name) like 'photo-%' and (select private.xa_is_agent((select auth.uid()), true)))
    or ((select private.is_admin()) and (select private.is_active()) and storage.filename(name) like 'poster-%')
  ));
drop policy if exists agent_media_read on storage.objects;
create policy agent_media_read on storage.objects for select to authenticated using (
  bucket_id = 'agent-media' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or ((select private.is_admin()) and (select private.is_active()))
  ));

create or replace function public.xa_set_photo(_path text) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _name text;
begin
  if not private.xa_is_agent(_u, true) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _path is null or _path !~ ('^' || _u::text || '/photo-[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$') then raise exception 'bad_file' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'agent-media' and name = _path) then raise exception 'bad_file' using errcode = 'P0001'; end if;
  update public.external_agents set photo_path = _path, photo_at = now(), updated_at = now() where user_id = _u;
  select full_name into _name from public.profiles where id = _u;
  perform private.xa_notify('notify_admin', 'Agent photo uploaded: ' || coalesce(_name, 'agent'),
    jsonb_build_array(coalesce(_name, 'An agent') || ' has uploaded a profile photo for their marketing poster.',
      'Open External agents, download the photo, design the poster and upload it there for them to print.'),
    'xa-photo-' || _u || '-' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_xa_set_poster(_agent uuid, _path text) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.external_agents where user_id = _agent) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if _path is null or _path !~ ('^' || _agent::text || '/poster-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$') then raise exception 'bad_file' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'agent-media' and name = _path) then raise exception 'bad_file' using errcode = 'P0001'; end if;
  update public.external_agents set poster_path = _path, poster_at = now(), updated_at = now() where user_id = _agent;
  perform private.xa_email_agent(_agent, 'Your marketing poster is ready',
    jsonb_build_array('We have made your LaundryPoint poster with your photo.',
      'Open your agent page, download it, print it and put it up where people will see it: your hostel, street, shop or church notice board.'),
    'xa-poster-' || _agent || '-' || extract(epoch from now())::bigint, '/agent/poster');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_xa_media() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_admin() and private.is_active()) then null else
    coalesce((select jsonb_object_agg(user_id, jsonb_build_object('photo_path', photo_path, 'photo_at', photo_at, 'poster_path', poster_path, 'poster_at', poster_at))
                from public.external_agents), '{}'::jsonb) end
$$;

create or replace function public.xa_media() returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('photo_path', photo_path, 'photo_at', photo_at, 'poster_path', poster_path, 'poster_at', poster_at)
    from public.external_agents where user_id = auth.uid()
$$;

revoke all on function public.xa_set_photo(text), public.admin_xa_set_poster(uuid, text), public.admin_xa_media(), public.xa_media() from public, anon;
grant execute on function public.xa_set_photo(text), public.admin_xa_set_poster(uuid, text), public.admin_xa_media(), public.xa_media() to authenticated;
