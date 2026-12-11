-- Subscriptions added at the desk before the customer pays (owner, 11 Dec 2026).
--   * Bliss adds the customer to a plan as "not paid yet". The subscription waits (status 'pending'): no pickups, no benefits.
--   * The customer is emailed: added to the plan, amount, how to pay (in the app, by transfer, or call us).
--   * When the money comes in (desk records it, or the customer pays in the app), the plan switches on from that day
--     and the normal "subscription activated" email goes out.
--   * Reminder emails 2 and 5 days later while it is still unpaid.

create or replace function private.sub_pay_info() returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((select jsonb_build_object('bank_name', m.bank_name, 'account_number', m.account_number, 'account_name', m.account_name)
                     from public.money_points m
                    where m.account_number = (select value->>'bank_account_number' from public.settings where key = 'pay_later') and m.active limit 1), '{}'::jsonb)
         || jsonb_build_object('phone', coalesce((select value->>'phone' from public.settings where key = 'contact'), '09132584627'))
$$;
revoke all on function private.sub_pay_info() from public, anon, authenticated;

create or replace function private.sub_unpaid_email(_sub uuid, _kind text) returns void language plpgsql security definer set search_path = ''
as $$
declare _s public.subscriptions; _p public.plans; _c public.profiles; _i jsonb := private.sub_pay_info(); _first text; _url text; _amount text;
begin
  select * into _s from public.subscriptions where id = _sub;
  if not found or _s.status <> 'pending' then return; end if;
  select * into _p from public.plans where id = _s.plan_id;
  select * into _c from public.profiles where id = _s.customer_id;
  if _c.email is null or _c.email like '%.invalid' or _c.email not like '%@%.%' then return; end if;
  _first := coalesce(nullif(split_part(trim(coalesce(_c.full_name, '')), ' ', 1), ''), 'there');
  _amount := private.naira(coalesce(_s.term_amount_kobo, _s.price_kobo));
  _url := 'https://laundrypoint.app/subscriptions/checkout?plan=' || _p.slug || '&billing_period=' || _s.billing_period;
  insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
  values (_c.id, _c.email, 'custom_notice', jsonb_build_object(
      'heading', case when _kind = 'added' then 'You have been added to ' || _p.name else 'Reminder: pay to start your ' || _p.name || ' plan' end,
      'lines', jsonb_build_array(
        case when _kind = 'added' then 'Hello ' || _first || ', we have added you to our ' || _p.name || ' laundry plan (' || replace(_s.billing_period, '_', ' ') || ').'
             else 'Hello ' || _first || ', your ' || _p.name || ' plan is waiting for payment.' end,
        'Amount to pay: ' || _amount || '. Your plan starts on the day we receive payment, and you then get ' || coalesce(_p.pieces_per_month, 0) || ' pieces' || case when coalesce(_p.pickups_per_month, 0) > 0 then ' and ' || _p.pickups_per_month || ' pickups' else '' end || ' every month.',
        'Pay in the app with the button below, or transfer ' || _amount || coalesce(' to ' || (_i->>'bank_name') || ', ' || (_i->>'account_number') || ' (' || (_i->>'account_name') || ')', '') || ' and call us on ' || (_i->>'phone') || ' so we confirm it.',
        'Until payment is received the plan is not active, so pickups and plan benefits are not available yet.'),
      'cta_url', _url, 'cta_label', 'Pay now'),
    'sub-unpaid-' || _kind || '-' || _sub)
  on conflict (idempotency_key) do nothing;
end $$;
revoke all on function private.sub_unpaid_email(uuid, text) from public, anon, authenticated;

-- Desk: add a customer to a plan without payment yet.
create or replace function public.staff_add_subscription_unpaid(_customer uuid, _plan_slug text, _billing_period text, _note text, _school_name text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _plan public.plans; _profile public.profiles; _term record; _sub public.subscriptions; _today date := private.today_lagos(); _end date;
        _n text := nullif(trim(coalesce(_note, '')), ''); _school text := nullif(trim(coalesce(_school_name, '')), '');
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _customer is null or _customer = auth.uid() then raise exception 'customer_not_found' using errcode = 'P0001'; end if;
  select * into _profile from public.profiles where id = _customer;
  if not found then raise exception 'customer_not_found' using errcode = 'P0001'; end if;
  if coalesce(_profile.status, 'active') <> 'active' then raise exception 'customer_restricted' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = _customer) then raise exception 'customer_is_staff' using errcode = 'P0001'; end if;
  if length(coalesce(_n, '')) > 200 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  select * into _plan from public.plans where slug = _plan_slug and active;
  if not found then raise exception 'plan_not_found' using errcode = 'P0001'; end if;
  select * into _term from private.plan_term_amount(_plan, _billing_period);
  if _term.total_kobo is null or _term.total_kobo <= 0 then raise exception 'invalid_plan_price' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended('staff_add_subscription:' || _customer::text, 0));
  perform private.roll_customer_subscriptions(_customer);
  if exists (select 1 from public.subscriptions where customer_id = _customer and status in ('active', 'pending_review')) then
    raise exception 'already_subscribed' using errcode = 'P0001';
  end if;

  if _plan.requires_student_id and private.student_status(_customer) <> 'approved' then
    if _school is null or length(_school) < 2 or length(_school) > 120 then raise exception 'school_required' using errcode = 'P0001'; end if;
    insert into public.student_verifications (customer_id, storage_path, school_name, status, reviewed_by, reviewed_at)
    values (_customer, 'in-person-check', _school, 'approved', auth.uid(), now());
  end if;

  -- Replace any earlier unpaid checkout for this customer.
  update public.payments set status = 'failed'
   where status = 'pending' and purpose = 'subscription'
     and invoice_id in (select i.id from public.subscription_invoices i join public.subscriptions s on s.id = i.subscription_id where s.customer_id = _customer and s.status = 'pending');
  update public.subscription_invoices set status = 'void'
   where status = 'due' and subscription_id in (select id from public.subscriptions where customer_id = _customer and status = 'pending');
  update public.subscriptions set status = 'cancelled', updated_at = now() where customer_id = _customer and status = 'pending';

  _end := (_today + make_interval(months => _term.months))::date - 1;
  insert into public.subscriptions (customer_id, plan_id, billing_period, status, price_kobo, term_amount_kobo, current_period_start, current_period_end)
  values (_customer, _plan.id, _billing_period, 'pending', _plan.monthly_price_kobo, _term.total_kobo,
          _today::timestamp at time zone 'Africa/Lagos', (_end + 1)::timestamp at time zone 'Africa/Lagos')
  returning * into _sub;
  insert into public.subscription_invoices (subscription_id, period_start, period_end, amount_kobo, status, plan_id, billing_period, monthly_price_kobo)
  values (_sub.id, _today, _end, _term.total_kobo, 'due', _plan.id, _billing_period, _plan.monthly_price_kobo);
  insert into public.subscription_events (event, detail)
  values ('subscription_added_unpaid', jsonb_build_object('subscription_id', _sub.id, 'customer_id', _customer, 'by', auth.uid(),
          'plan_id', _plan.id, 'billing_period', _billing_period, 'amount_kobo', _term.total_kobo, 'note', _n));
  perform private.sub_unpaid_email(_sub.id, 'added');
  return jsonb_build_object('ok', true, 'subscription_id', _sub.id, 'plan_name', _plan.name, 'billing_period', _billing_period, 'amount_kobo', _term.total_kobo,
    'customer_email', case when _profile.email like '%.invalid' then null else _profile.email end);
end $$;

-- Desk: the customer has now paid. The plan starts today, for the full term.
create or replace function public.staff_pay_pending_subscription(_subscription uuid, _mode text, _money_point uuid, _note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _sub public.subscriptions; _plan public.plans; _inv public.subscription_invoices; _term record; _today date := private.today_lagos(); _end date;
        _n text := nullif(trim(coalesce(_note, '')), ''); _ref text; _pay uuid; _settle jsonb; _result public.subscriptions;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _mode not in ('cash', 'transfer', 'pos') then raise exception 'invalid_payment_mode' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.money_points where id = _money_point and active and kind <> 'online') then raise exception 'money_point_required' using errcode = 'P0001'; end if;
  if _mode <> 'cash' and (_n is null or length(_n) < 3) then raise exception 'note_required' using errcode = 'P0001'; end if;
  if length(coalesce(_n, '')) > 200 then raise exception 'note_too_long' using errcode = 'P0001'; end if;

  select * into _sub from public.subscriptions where id = _subscription for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff_add_subscription:' || _sub.customer_id::text, 0));
  if _sub.status <> 'pending' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _sub.customer_id = auth.uid() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _plan from public.plans where id = _sub.plan_id;
  select * into _term from private.plan_term_amount(_plan, _sub.billing_period);
  select * into _inv from public.subscription_invoices where subscription_id = _sub.id and status = 'due' and subscription_pickup_id is null
   order by created_at desc limit 1 for update;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;

  -- The plan runs from the day the money is received.
  _end := (_today + make_interval(months => _term.months))::date - 1;
  update public.payments set status = 'failed' where invoice_id = _inv.id and status = 'pending';
  update public.subscription_invoices set period_start = _today, period_end = _end where id = _inv.id returning * into _inv;

  _ref := 'LP-DESK-SUB-' || encode(extensions.gen_random_bytes(8), 'hex');
  insert into public.payments (invoice_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by)
  values (_inv.id, _sub.customer_id, 'subscription', 'payment', _mode, _inv.amount_kobo, _ref, 'pending', _money_point,
          left('Desk subscription (paid later): ' || _plan.name || ' (' || _sub.billing_period || ')' || coalesce(' · ' || _n, ''), 300), auth.uid())
  returning id into _pay;
  update public.subscription_invoices set payment_id = _pay where id = _inv.id;
  _settle := public.settle_online_payment(_ref, _mode, _inv.amount_kobo);
  if coalesce((_settle->>'needs_review')::boolean, false) then raise exception 'subscription_not_activated' using errcode = 'P0001'; end if;
  select * into _result from public.subscriptions where id = _sub.id;
  if _result.status not in ('active', 'pending_review') then raise exception 'subscription_not_activated' using errcode = 'P0001'; end if;
  insert into public.subscription_events (event, detail)
  values ('subscription_added_by_staff', jsonb_build_object('subscription_id', _sub.id, 'customer_id', _sub.customer_id, 'by', auth.uid(), 'kind', 'paid_later',
          'plan_id', _plan.id, 'billing_period', _sub.billing_period, 'amount_kobo', _inv.amount_kobo, 'mode', _mode, 'money_point_id', _money_point,
          'reference', _ref, 'starts_on', _today, 'ends_on', _end));
  return jsonb_build_object('ok', true, 'plan_name', _plan.name, 'amount_kobo', _inv.amount_kobo, 'starts_on', _today, 'ends_on', _end, 'reference', _ref);
end $$;

-- Desk: plans waiting for payment.
create or replace function public.staff_pending_subscriptions() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_money_staff() and private.is_active()) then null else
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'customer', c.full_name, 'phone', c.phone, 'plan', p.name, 'billing_period', s.billing_period,
        'amount_kobo', coalesce(s.term_amount_kobo, s.price_kobo), 'created_at', s.created_at,
        'by_desk', exists (select 1 from public.subscription_events e where e.event = 'subscription_added_unpaid' and e.subscription_id = s.id))
        order by s.created_at desc)
      from public.subscriptions s join public.profiles c on c.id = s.customer_id join public.plans p on p.id = s.plan_id
     where s.status = 'pending' and exists (select 1 from public.subscription_invoices i where i.subscription_id = s.id and i.status = 'due')), '[]'::jsonb) end
$$;

-- Desk: cancel a plan that was added by mistake and never paid.
create or replace function public.staff_cancel_pending_subscription(_subscription uuid, _reason text) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _r text := nullif(trim(coalesce(_reason, '')), '');
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _r is null or length(_r) < 3 then raise exception 'note_required' using errcode = 'P0001'; end if;
  update public.subscriptions set status = 'cancelled', updated_at = now() where id = _subscription and status = 'pending';
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  update public.subscription_invoices set status = 'void' where subscription_id = _subscription and status = 'due';
  update public.payments set status = 'failed' where status = 'pending' and invoice_id in (select id from public.subscription_invoices where subscription_id = _subscription);
  insert into public.subscription_events (event, detail)
  values ('subscription_unpaid_cancelled', jsonb_build_object('subscription_id', _subscription, 'customer_id', (select customer_id from public.subscriptions where id = _subscription), 'by', auth.uid(), 'reason', left(_r, 200)));
  return jsonb_build_object('ok', true);
end $$;

-- Reminders 2 and 5 days after a desk "pay later" plan, while still unpaid. Daily at 10:17 Lagos.
create or replace function public.send_unpaid_subscription_reminders() returns integer language plpgsql security definer set search_path = ''
as $$
declare _r record; _n int := 0;
begin
  for _r in
    select s.id, (private.today_lagos() - (s.created_at at time zone 'Africa/Lagos')::date) as age
      from public.subscriptions s
     where s.status = 'pending'
       and exists (select 1 from public.subscription_events e where e.event = 'subscription_added_unpaid' and e.subscription_id = s.id)
  loop
    if _r.age in (2, 5) then perform private.sub_unpaid_email(_r.id, 'remind' || _r.age); _n := _n + 1; end if;
  end loop;
  return _n;
end $$;
revoke all on function public.send_unpaid_subscription_reminders() from public, anon, authenticated;
select cron.schedule('subscription-unpaid-reminders', '17 9 * * *', 'select public.send_unpaid_subscription_reminders()');

revoke all on function public.staff_add_subscription_unpaid(uuid, text, text, text, text), public.staff_pay_pending_subscription(uuid, text, uuid, text),
  public.staff_pending_subscriptions(), public.staff_cancel_pending_subscription(uuid, text) from public, anon;
grant execute on function public.staff_add_subscription_unpaid(uuid, text, text, text, text), public.staff_pay_pending_subscription(uuid, text, uuid, text),
  public.staff_pending_subscriptions(), public.staff_cancel_pending_subscription(uuid, text) to authenticated;
