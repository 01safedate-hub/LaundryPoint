-- Owner, 12 Dec 2026: automatic "we miss you" emails to customers who stopped ordering.
--   * 21 days after their last order, and again at 45 days if they still have not come back. Once per lapse.
--   * Only real emails, never staff, partners, plan subscribers, customers who still owe us, or anyone who unsubscribed. Every email has the unsubscribe link.
--   * Daily at 11:37 Lagos.
create or replace function public.send_winback_emails() returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; _n int := 0; _rc int; _first text; _phone text := coalesce((select value->>'phone' from public.settings where key = 'contact'), '09132584627');
        _promo boolean := private.promo_active();
begin
  for r in
    with last_o as (
      select o.customer_id, max(o.created_at) as last_at,
             (array_agg(o.id order by o.created_at desc))[1] as last_id, count(*) as orders
        from public.orders o where o.status <> 'cancelled' and o.items_total_kobo > 0 group by o.customer_id)
    select p.id, p.email, p.full_name, p.unsub_token, l.last_id, l.orders,
           (private.today_lagos() - (l.last_at at time zone 'Africa/Lagos')::date) as days
      from last_o l join public.profiles p on p.id = l.customer_id
     where p.email like '%@%.%' and p.email not like '%.invalid' and p.marketing_unsubscribed_at is null
       and coalesce(p.status, 'active') = 'active'
       and not exists (select 1 from public.user_roles u where u.user_id = p.id)
       and not exists (select 1 from public.external_agents a where a.user_id = p.id)
       and not exists (select 1 from public.subscriptions s where s.customer_id = p.id and s.status = 'active')
       and not exists (select 1 from public.orders x where x.customer_id = p.id and x.status <> 'cancelled' and (x.pay_later_at is not null or x.status in ('counted', 'count_confirmed')) and private.order_amount_due(x) > 0)
  loop
    continue when r.days < 21 or r.days > 90;
    _first := coalesce(nullif(split_part(trim(coalesce(r.full_name, '')), ' ', 1), ''), 'there');
    if r.days < 45 then
      insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
      values (r.id, r.email, 'campaign', jsonb_build_object(
        'subject', 'We miss you, ' || _first || ' 🧺', 'heading', 'We miss you, {name}!', 'name', _first,
        'body', 'It has been ' || r.days || ' days since your last LaundryPoint order. Your clothes, bedsheets and curtains are probably piling up again.' || E'\n\n'
          || case when _promo then 'Our promo prices are still on: most clothes are ₦400 a piece. ' else '' end
          || 'Call us on ' || _phone || ' and we will come and pick them up, wash, iron and bring them back.' || E'\n\n'
          || 'Washing every week? Ask about our monthly plans: it costs less than paying each time.',
        'cta_url', 'https://laundrypoint.app/request', 'cta_label', 'Book a pickup', 'unsub_token', r.unsub_token),
        'winback-1-' || r.last_id)
      on conflict (idempotency_key) do nothing;
    else
      insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
      values (r.id, r.email, 'campaign', jsonb_build_object(
        'subject', _first || ', is everything okay?', 'heading', 'How far, {name}?', 'name', _first,
        'body', 'We have not washed for you in a while and we want you back.' || E'\n\n'
          || 'If anything was not right with your last order, reply to this email or call ' || _phone || ' and tell us. We will make it right.' || E'\n\n'
          || 'We also clean homes and offices now. One call and we sort your laundry and your space.',
        'cta_url', 'https://laundrypoint.app/request', 'cta_label', 'Book a pickup', 'unsub_token', r.unsub_token),
        'winback-2-' || r.last_id)
      on conflict (idempotency_key) do nothing;
    end if;
    get diagnostics _rc = row_count; _n := _n + _rc;
  end loop;
  return _n;
end $$;
revoke all on function public.send_winback_emails() from public, anon, authenticated;
select cron.schedule('customer-winback-emails', '37 10 * * *', 'select public.send_winback_emails()');

-- "Dr ben" should be greeted as "Ben", not "Dr". Used by the win-back and weekend emails (applied as first_name_skips_titles).
create or replace function private.first_name(_full text, _fallback text default 'there') returns text language sql immutable set search_path = ''
as $$
  select coalesce(nullif(initcap(split_part(regexp_replace(trim(coalesce(_full, '')), '^((dr|mr|mrs|miss|ms|madam|engr|chief|prof|barr|pastor|rev|sir)\.?\s+)+', '', 'i'), ' ', 1)), ''), _fallback)
$$;
grant execute on function private.first_name(text, text) to authenticated, service_role;
do $$ declare d text; begin
  d := pg_get_functiondef('public.send_winback_emails'::regproc);
  d := replace(d, $r$coalesce(nullif(split_part(trim(coalesce(r.full_name, '')), ' ', 1), ''), 'there')$r$, $r$private.first_name(r.full_name, 'there')$r$);
  execute d;
  d := pg_get_functiondef('public.send_scheduled_campaign'::regproc);
  d := replace(d, $r$coalesce(nullif(split_part(trim(coalesce(_r.full_name, '')), ' ', 1), ''), 'Boss')$r$, $r$private.first_name(_r.full_name, 'Boss')$r$);
  d := replace(d, $r$coalesce(nullif(split_part(trim(coalesce(_r.full_name, '')), ' ', 1), ''), 'there')$r$, $r$private.first_name(_r.full_name, 'there')$r$);
  execute d;
end $$;
