-- Scheduled marketing emails (owner, 9 Dec 2026).
--   Customers: Friday evening and Saturday morning about laundry (30 rotating messages), Sunday about cleaning only (12).
--   Agents (in-house delivery agents on target pay + approved external partners): Monday morning motivation (12).
--   Every customer email carries the unsubscribe link; anyone who unsubscribes is never emailed again.
--   Placeholders: {name} = first name, {phone} = our call line.

alter table public.profiles add column if not exists marketing_unsubscribed_at timestamptz;
create or replace function public.unsubscribe_marketing(_token uuid) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set marketing_opt_in = false, marketing_unsubscribed_at = coalesce(marketing_unsubscribed_at, now()) where unsub_token = _token;
  return found;
end $$;

create table if not exists public.marketing_templates (
  audience text not null check (audience in ('laundry', 'cleaning', 'agent')),
  seq integer not null,
  subject text not null check (length(subject) <= 120),
  heading text not null check (length(heading) <= 140),
  body text not null check (length(body) <= 1200),
  cta_url text not null,
  cta_label text not null,
  active boolean not null default true,
  primary key (audience, seq)
);
alter table public.marketing_templates enable row level security;
revoke all on table public.marketing_templates from anon, authenticated;

insert into public.settings (key, value) values ('scheduled_campaigns', '{"enabled": true, "next": {"laundry": 0, "cleaning": 0, "agent": 0}}'::jsonb)
on conflict (key) do nothing;

insert into public.marketing_templates (audience, seq, subject, heading, body, cta_url, cta_label) values
('laundry', 0, 'Boss, no enter weekend with dirty clothes 🧺', 'Good day {name}, weekend don land!', 'Weekend na for rest, no be for bucket and soap.

Call us make we come collect your clothes, wash, iron and bring dem back fresh. 📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 1, 'When last you wash those curtains?', '{name}, your curtains dey beg for wash', 'Curtains dey gather dust pass wetin you think, and na weekend be the best time to wash am.

We wash curtains, duvets and bedsheets too. Call us make we come carry dem: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 2, 'Na Saturday be this 👀 call us quick', 'How far {name}? Na Saturday!', 'Before the day finish, call us make we come carry those your clothes wash.

You go rest, we go do the work. 📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 3, 'Your Monday shirt is still dirty', '{name}, Monday is coming', 'That shirt you want to wear on Monday? Still in the laundry basket.

Send it to us this weekend and it comes back washed and ironed, ready to go. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 4, 'Stop spending your Saturday washing', 'Your Saturday is too sweet for washing, {name}', 'Hours of scrubbing, wringing and ironing. Or one phone call.

We pick up, wash, iron and deliver. You enjoy your weekend. 📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 5, 'Boss, light don take your iron again? 😅', 'No light? No wahala, {name}', 'NEPA no go stop your clothes from being sharp.

We wash and iron everything with steady power. Call us make we come collect: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 6, 'Water don finish for your house?', '{name}, no stress yourself fetching water', 'Washing clothes with no water na serious wahala.

Leave am for us. We pick up, wash and return dem clean. 📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 7, 'That pile of clothes is not going anywhere', '{name}, that pile is still there', 'You have been looking at that pile all week. It will not wash itself.

One call and it is gone, then back to you clean and ironed. {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 8, 'Owambe tomorrow? Your agbada must shine ✨', '{name}, make your outfit sharp for the party', 'Agbada, kaftan, lace, senator: we wash and iron dem so you go stand out.

Call us today so we deliver before your event: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 9, 'Church clothes ready for Sunday? ⛪', '{name}, Sunday is tomorrow', 'Make your Sunday best clean and well ironed.

Call us this Saturday morning and we will sort it out: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 10, 'Your duvet has a smell. We said it. 🙈', 'Boss {name}, when last you wash your duvet?', 'Duvets and bedsheets hold sweat and dust for weeks. You deserve fresh bedding.

We wash big items too. Call {phone} make we come carry am.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 11, 'Hand washing is hurting your hands', '{name}, rest your hands this weekend', 'Hard scrubbing, sore palms, tired back. E no worth am.

Let our machines and team handle it. Pickup and delivery: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 12, 'Make your clothes smell fresh again', 'Fresh clothes, fresh mood, {name}', 'Nothing beats putting on clothes that smell clean and feel soft.

Send them to us this weekend. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 13, 'Boss, subscribe and pay less 💰', '{name}, washing every week? Subscribe', 'If you wash every week, a monthly plan is cheaper than paying each time, and we pick up on schedule.

See the plans or call {phone}.', 'https://laundrypoint.app/subscriptions', 'See the plans'),
('laundry', 14, 'Your white shirts are not white anymore', '{name}, bring back the white', 'Yellow collars and grey whites? We wash whites separately so they come back bright.

Call {phone} make we come collect.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 15, 'Friday night: one call, clean clothes Monday', 'Happy Friday, {name}! 🎉', 'Start the weekend light. Call us tonight or tomorrow morning and we will collect your clothes.

They come back washed and ironed. 📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 16, 'Students: no time to wash? We got you 📚', '{name}, focus on your books', 'Lectures, tests, projects. Washing should not be on that list.

We pick up from your hostel and bring it back clean. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 17, 'Busy week? Let us handle the washing', 'You worked hard this week, {name}', 'Use the weekend to rest, not to wash.

One call and your laundry is sorted. {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 18, 'Rainy day? Your clothes no go dry', '{name}, rain no go stop your clothes', 'Clothes on the line in this weather go smell. We wash and dry dem properly.

Call {phone} make we come collect.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 19, 'Your suit needs proper care 👔', '{name}, your suit deserves better', 'Suits and blazers need gentle washing and careful pressing.

We treat them right. Call {phone} to book a pickup.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 20, 'How far boss, clothes don pile?', 'How far {name}? E don tey', 'We never hear from you for a while o. Clothes don pile?

Call us make we come carry dem this weekend: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 21, 'Ironing 20 shirts? Not this weekend', '{name}, put the iron down', 'Ironing takes forever, and the heat no easy.

We wash and iron every piece neatly. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 22, 'Your kids'' school uniforms for Monday 🎒', '{name}, are the uniforms ready?', 'Monday morning rush with dirty uniforms? Avoid it.

Send them to us this weekend and they come back clean and ironed. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 23, 'Stubborn stains? Bring dem come', '{name}, that stain fit comeout', 'Food, oil, sweat stains: we treat them before washing.

Call us make we come collect: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 24, 'We pick up. You relax. 🛋️', 'Relax this weekend, {name}', 'No need to leave your house. We come to you, collect your clothes and bring them back clean.

📞 {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 25, 'Bedsheets last changed when? 🛏️', '{name}, fresh sheets tonight?', 'Clean bedsheets mean better sleep. Send us your sheets and pillowcases this weekend.

Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 26, 'Your gym clothes are begging 🏃', '{name}, those gym clothes...', 'Sweaty gym wear left in a bag smells fast. Let us wash them properly.

Call {phone} make we come collect.', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 27, 'Clean clothes, no stories', 'No stories this weekend, {name}', 'No water, no light, no time, no energy? All na excuses we fit solve.

Call LaundryPoint: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 28, 'Saturday plan: rest. Our plan: your laundry.', 'Saturday mood, {name} 😎', 'You rest, we wash. Simple.

Call us now make we come carry the clothes: {phone}', 'https://laundrypoint.app/request', 'Book a pickup'),
('laundry', 29, 'Look sharp for the new week', 'New week, sharp look, {name}', 'Start Monday in clean, well ironed clothes.

Send your laundry to us this weekend. Call {phone}.', 'https://laundrypoint.app/request', 'Book a pickup'),
('cleaning', 0, 'Boss, your house needs proper cleaning 🧹', 'Good day {name}, we clean houses too', 'Dust under the bed, greasy kitchen, dirty toilet? Our team does proper deep cleaning.

Call us to book: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 1, 'Sunday rest, Monday clean house', '{name}, come home to a clean house', 'Imagine walking into a spotless home after a long Monday.

Book a clean today. 📞 {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 2, 'Weekly cleaning is cheaper than you think', '{name}, subscribe for weekly or monthly cleaning', 'Regular plans come with discounts, and you never have to remember to book.

Reach us now: {phone}', 'https://laundrypoint.app/cleaning', 'See cleaning plans'),
('cleaning', 3, 'How far boss, the house don dirty?', 'How far {name}? We dey clean house too o', 'Better proper cleaning, no be just sweeping.

Call us make we come: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 4, 'Moving in or out? We clean it all', '{name}, moving soon?', 'We do move-in and move-out cleaning so you start fresh or hand over clean.

Call {phone}.', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 5, 'Your kitchen deserves a deep clean 🍳', '{name}, that kitchen grease...', 'Oily walls, dirty cooker, stained sink? We scrub it all.

Book a deep clean: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 6, 'Office dirty? Clients notice', '{name}, we clean offices too', 'A clean office makes a strong first impression.

We clean offices and shops on your schedule. Call {phone}.', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 7, 'Your toilet and bathroom, sparkling ✨', '{name}, make your bathroom shine', 'Stains, smell, slippery tiles? Our team cleans bathrooms properly.

📞 {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 8, 'Visitors coming? Clean house first', '{name}, guests are coming?', 'Do not stress before your visitors arrive. We clean, you host.

Book now: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 9, 'Hostel room cleaning for students 🎓', '{name}, your room deserves better', 'Clean room, clear mind. We clean hostel rooms and apartments too.

Call {phone}.', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 10, 'Spend Sunday resting, not scrubbing', 'Rest today, {name}', 'Let us handle the cleaning this week while you rest.

Subscribe weekly or monthly, or book once: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('cleaning', 11, 'Dust is making you sneeze 🤧', '{name}, that dust is not good for you', 'Dusty fans, windows and furniture can make you sick.

Book a proper clean today: {phone}', 'https://laundrypoint.app/cleaning', 'Book a clean'),
('agent', 0, 'New week, new money 💪', 'Good morning {name}! New week don start', 'Every client you bring this week is money in your pocket.

Start today: call 5 people you know who hate washing clothes.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 1, 'Your target is waiting for you 🎯', '{name}, today is day 1', 'The partners who hit their target start strong on Monday, not on Friday.

Go out today and talk to 10 people. One of them needs us.', 'https://laundrypoint.app/{home}', 'See my target'),
('agent', 2, 'Where are the clothes? Hostels, offices, estates', 'Go where the clothes are, {name}', 'Students, busy workers and families all need clean clothes every week.

Visit one hostel, one office and one estate this week.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 3, 'One loyal client = money every week', '{name}, find your regulars', 'A client who sends 15 clothes every week is worth more than 10 one-time clients.

Ask your best clients to subscribe so they keep coming back.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 4, 'Share your price image today 📲', '{name}, post on your status today', 'Download your price image from your page and post it on your WhatsApp status this morning.

People who see it every week end up calling.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 5, 'Follow up = more money', 'Call them back, {name}', 'Clients who used us last week need us again this week.

Call or message every client from last week today.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 6, 'Big items count double 🛏️', '{name}, ask about curtains and duvets', 'Curtains, duvets, suits and agbada count as 2 towards your target.

Ask every client: "Any curtain or duvet to wash?"', 'https://laundrypoint.app/{home}', 'See my target'),
('agent', 7, 'Unpaid clients = lost money', '{name}, collect what is owed', 'Clothes only count when the client pays. Check your page for clients who have not paid and call them today.', 'https://laundrypoint.app/{home}', 'See unpaid clients'),
('agent', 8, 'Champions start on Monday 🏆', 'Let''s go, {name}!', 'Last week is gone. This week is a fresh start.

Set your goal: how many clients will you bring by Wednesday?', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 9, 'Talk to 10 people today', '{name}, the 10-people rule', 'Talk to 10 people a day and you will find at least one client.

Simple, but it works.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 10, 'Tell them we clean houses too 🧹', '{name}, more to sell', 'Your clients also need home and office cleaning. Tell them about it.

Every new service is another reason to call them.', 'https://laundrypoint.app/{home}', 'Open my page'),
('agent', 11, 'Your effort this week = your pay next week', 'Good morning {name} ☀️', 'Your pay grows with every client you bring.

Go out today, be polite, be on time, and always quote our real prices.', 'https://laundrypoint.app/{home}', 'Open my page')
on conflict (audience, seq) do nothing;

-- Sends the next message for one audience. _audience: laundry | cleaning | agent. Idempotent per Lagos day.
create or replace function public.send_scheduled_campaign(_audience text) returns integer language plpgsql security definer set search_path = ''
as $$
declare _cfg jsonb; _count int; _seq int; _t public.marketing_templates; _phone text; _today text := private.today_lagos()::text; _n int := 0; _r record; _first text; _home text; _rc int;
begin
  select value into _cfg from public.settings where key = 'scheduled_campaigns' for update;
  if not coalesce((_cfg->>'enabled')::boolean, false) then return 0; end if;
  select count(*) into _count from public.marketing_templates where audience = _audience and active;
  if _count = 0 then return 0; end if;
  _seq := coalesce((_cfg->'next'->>_audience)::int, 0) % _count;
  select * into _t from public.marketing_templates where audience = _audience and active order by seq offset _seq limit 1;
  _phone := coalesce((select value->>'phone' from public.settings where key = 'contact'), '09132584627');

  if _audience in ('laundry', 'cleaning') then
    for _r in
      select p.id, p.email, p.full_name, p.unsub_token from public.profiles p
       where p.email is not null and p.email like '%@%.%' and p.email not like '%.invalid'
         and coalesce(p.status, 'active') = 'active' and p.marketing_unsubscribed_at is null
         and not exists (select 1 from public.user_roles r where r.user_id = p.id)
         and not exists (select 1 from public.external_agents a where a.user_id = p.id)
    loop
      _first := coalesce(nullif(split_part(trim(coalesce(_r.full_name, '')), ' ', 1), ''), 'Boss');
      insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
      values (_r.id, _r.email, 'campaign', jsonb_build_object(
          'subject', replace(_t.subject, '{name}', _first), 'heading', replace(_t.heading, '{phone}', _phone),
          'name', _first, 'body', replace(replace(_t.body, '{phone}', _phone), '{name}', _first),
          'cta_url', _t.cta_url, 'cta_label', _t.cta_label, 'unsub_token', _r.unsub_token),
        'sched-' || _audience || '-' || _today || '-' || _r.id)
      on conflict (idempotency_key) do nothing;
      get diagnostics _rc = row_count; _n := _n + _rc;
    end loop;
  else
    for _r in
      select p.id, p.email, p.full_name, 'agent' as home from public.external_agents a join public.profiles p on p.id = a.user_id
       where a.status = 'approved' and coalesce(p.status, 'active') = 'active'
      union
      select p.id, p.email, p.full_name, 'staff/my-target' from public.inhouse_agent_plans pl join public.profiles p on p.id = pl.user_id
       where pl.active and coalesce(p.status, 'active') = 'active'
    loop
      continue when _r.email is null or _r.email not like '%@%.%' or _r.email like '%.invalid';
      _first := coalesce(nullif(split_part(trim(coalesce(_r.full_name, '')), ' ', 1), ''), 'there');
      _home := _r.home;
      insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
      values (_r.id, _r.email, 'custom_notice', jsonb_build_object(
          'heading', replace(_t.heading, '{name}', _first),
          'lines', (select coalesce(jsonb_agg(x), '[]'::jsonb) from regexp_split_to_table(replace(_t.body, '{name}', _first), E'\n\n') x where trim(x) <> ''),
          'cta_url', replace(_t.cta_url, '{home}', _home), 'cta_label', _t.cta_label),
        'sched-agent-' || _today || '-' || _r.id)
      on conflict (idempotency_key) do nothing;
      get diagnostics _rc = row_count; _n := _n + _rc;
    end loop;
  end if;

  -- Move to the next message only when this one actually went out (a repeat run on the same day sends nothing).
  if _n > 0 then
    update public.settings set value = jsonb_set(value, array['next', _audience], to_jsonb((_seq + 1) % _count)) where key = 'scheduled_campaigns';
  end if;
  return _n;
end $$;
revoke all on function public.send_scheduled_campaign(text) from public, anon, authenticated;

-- Lagos times: Friday 18:07, Saturday 09:33 (laundry); Sunday 15:12 (cleaning); Monday 07:41 (agents). Cron is UTC.
select cron.schedule('campaign-friday-laundry', '7 17 * * 5', $$select public.send_scheduled_campaign('laundry')$$);
select cron.schedule('campaign-saturday-laundry', '33 8 * * 6', $$select public.send_scheduled_campaign('laundry')$$);
select cron.schedule('campaign-sunday-cleaning', '12 14 * * 0', $$select public.send_scheduled_campaign('cleaning')$$);
select cron.schedule('campaign-monday-agents', '41 6 * * 1', $$select public.send_scheduled_campaign('agent')$$);
