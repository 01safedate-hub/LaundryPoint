-- External agents: emails at every step so applicants are never left wondering (owner, 8 Dec 2026).
--   * Application received (pending approval) with what happens next.
--   * Hub visit recorded.
--   * After approval: upload your photo for your poster.
create or replace function private.xa_lifecycle_emails() returns trigger language plpgsql security definer set search_path = ''
as $$
declare _first text; _hub jsonb := coalesce((select value from public.settings where key = 'hub'), '{}'::jsonb);
begin
  select split_part(coalesce(full_name, ''), ' ', 1) into _first from public.profiles where id = new.user_id;
  if tg_op = 'INSERT' and new.status = 'pending' then
    perform private.xa_email_agent(new.user_id, 'We received your application',
      jsonb_build_array(
        'Hello ' || coalesce(nullif(_first, ''), 'there') || ', thank you for applying to be a LaundryPoint partner. Your application is now waiting for approval.',
        case when new.mode = 'dropoff'
             then 'Next step: visit our hub once so we can meet you' || coalesce(': ' || nullif(_hub->>'address', ''), '') || '. We approve drop-off partners after the visit.'
             else 'Next step: we will call you on the phone number on your account to confirm where you are.' end,
        'Your weekly target: ' || new.target_units || ' clothes. Each week (Monday to Sunday) is one round.',
        'You will get an email as soon as you are approved. You can check your status any time on your partner page.'),
      'xa-received-' || new.user_id);
  elsif tg_op = 'UPDATE' then
    if old.hub_visited_at is null and new.hub_visited_at is not null and new.status = 'pending' then
      perform private.xa_email_agent(new.user_id, 'Thanks for visiting our hub',
        jsonb_build_array('It was good to meet you. Your application is now with the manager for approval.',
          'You will get an email as soon as it is approved.'), 'xa-hubvisit-' || new.user_id);
    end if;
    if old.status <> 'approved' and new.status = 'approved' and new.photo_path is null then
      perform private.xa_email_agent(new.user_id, 'Next: upload your photo for your poster',
        jsonb_build_array('Welcome on board! We make every partner a LaundryPoint poster with their photo and phone number to print and put up.',
          'Open “My poster” on your partner page and upload a clear photo of your face and shoulders, in good light.',
          'Your first round starts now: every cloth your clients pay for this week counts.'),
        'xa-photo-ask-' || new.user_id, '/agent/poster');
    end if;
  end if;
  return new;
end $$;
revoke all on function private.xa_lifecycle_emails() from public, anon, authenticated;

drop trigger if exists external_agents_lifecycle_emails on public.external_agents;
create trigger external_agents_lifecycle_emails after insert or update of status, hub_visited_at on public.external_agents
  for each row execute function private.xa_lifecycle_emails();

-- Applicants who are already waiting get the "received" email now.
do $$ declare r record; _first text; _hub jsonb := coalesce((select value from public.settings where key = 'hub'), '{}'::jsonb);
begin
  for r in select * from public.external_agents where status = 'pending' loop
    select split_part(coalesce(full_name, ''), ' ', 1) into _first from public.profiles where id = r.user_id;
    perform private.xa_email_agent(r.user_id, 'We received your application',
      jsonb_build_array(
        'Hello ' || coalesce(nullif(_first, ''), 'there') || ', thank you for applying to be a LaundryPoint partner. Your application is now waiting for approval.',
        case when r.mode = 'dropoff'
             then 'Next step: visit our hub once so we can meet you' || coalesce(': ' || nullif(_hub->>'address', ''), '') || '. We approve drop-off partners after the visit.'
             else 'Next step: we will call you on the phone number on your account to confirm where you are.' end,
        'Your weekly target: ' || r.target_units || ' clothes. Each week (Monday to Sunday) is one round.',
        'You will get an email as soon as you are approved. You can check your status any time on your partner page.'),
      'xa-received-' || r.user_id);
  end loop;
end $$;
