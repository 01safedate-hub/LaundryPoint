-- Root cause: the upload policy called private.xa_is_agent(), which signed-in users are not allowed to run, so every
-- partner photo upload was refused. Use a helper that only answers "am I an approved partner?".
create or replace function private.xa_me_approved() returns boolean language sql stable security definer set search_path = ''
as $$ select private.xa_is_agent((select auth.uid()), true) $$;
revoke all on function private.xa_me_approved() from public, anon;
grant execute on function private.xa_me_approved() to authenticated;

drop policy if exists agent_media_insert on storage.objects;
create policy agent_media_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'agent-media' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and storage.filename(name) like 'photo-%' and (select private.xa_me_approved()))
    or ((select private.is_admin()) and (select private.is_active()) and storage.filename(name) like 'poster-%')
  ));
