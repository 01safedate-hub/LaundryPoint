-- Senior staff (cashier, secretary, admin, super admin) add a customer to a subscription plan after the
-- customer has PAID in full at the desk (cash, transfer or POS). Standing rule: never on credit, never free.
--
-- The plan is switched on through settle_online_payment, the same code that activates online payments, so
-- dates, renewals, reminders, emails and the daily sales summary all behave exactly like an online checkout.
-- If the customer already has an active plan, the paid term is booked to start when the current one ends.

create or replace function public.staff_add_subscription(
  _customer uuid, _plan_slug text, _billing_period text, _mode text, _money_point uuid, _note text, _school_name text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  _plan public.plans; _profile public.profiles; _term record; _sub public.subscriptions; _invoice public.subscription_invoices;
  _today date := (now() at time zone 'Africa/Lagos')::date; _start date; _end date; _kind text;
  _reference text; _payment uuid; _settle jsonb; _n text := nullif(trim(coalesce(_note, '')), ''); _school text := nullif(trim(coalesce(_school_name, '')), '');
  _result public.subscriptions;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _customer is null or _customer = auth.uid() then raise exception 'customer_not_found' using errcode = 'P0001'; end if;
  select * into _profile from public.profiles where id = _customer;
  if not found then raise exception 'customer_not_found' using errcode = 'P0001'; end if;
  if coalesce(_profile.status, 'active') <> 'active' then raise exception 'customer_restricted' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_roles where user_id = _customer) then raise exception 'customer_is_staff' using errcode = 'P0001'; end if;

  select * into _plan from public.plans where slug = _plan_slug and active;
  if not found then raise exception 'plan_not_found' using errcode = 'P0001'; end if;
  if coalesce(_plan.monthly_price_kobo, 0) <= 0 then raise exception 'invalid_plan_price' using errcode = 'P0001'; end if;
  select * into _term from private.plan_term_amount(_plan, _billing_period);   -- also validates the billing period
  if _term.total_kobo <= 0 then raise exception 'invalid_plan_price' using errcode = 'P0001'; end if;

  if _mode not in ('cash', 'transfer', 'pos') then raise exception 'invalid_payment_mode' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.money_points where id = _money_point and active and kind <> 'online') then
    raise exception 'money_point_required' using errcode = 'P0001';
  end if;
  if _mode <> 'cash' and (_n is null or length(_n) < 3) then raise exception 'note_required' using errcode = 'P0001'; end if;
  if length(coalesce(_n, '')) > 200 then raise exception 'note_too_long' using errcode = 'P0001'; end if;

  -- One add at a time per customer, so a double tap cannot take two payments.
  perform pg_advisory_xact_lock(hashtextextended('staff_add_subscription:' || _customer::text, 0));
  perform private.roll_customer_subscriptions(_customer);

  if exists (select 1 from public.subscriptions where customer_id = _customer and status = 'pending_review') then
    raise exception 'subscription_under_review' using errcode = 'P0001';
  end if;

  -- Student plans: the staff member checks the student ID in person and records the school.
  if _plan.requires_student_id and private.student_status(_customer) <> 'approved' then
    if _school is null or length(_school) < 2 or length(_school) > 120 then raise exception 'school_required' using errcode = 'P0001'; end if;
    insert into public.student_verifications (customer_id, storage_path, school_name, status, reviewed_by, reviewed_at)
    values (_customer, 'in-person-check', _school, 'approved', auth.uid(), now());
  end if;

  select * into _sub from public.subscriptions where customer_id = _customer and status = 'active'
   order by current_period_end desc limit 1 for update;

  if found then
    -- Already subscribed: the paid term starts the day the current one ends.
    _kind := 'next_term';
    _start := (_sub.current_period_end at time zone 'Africa/Lagos')::date;
    _end := (_start + make_interval(months => _term.months))::date - 1;
    if exists (select 1 from public.subscription_invoices i where i.subscription_id = _sub.id and i.status = 'paid'
                 and i.subscription_pickup_id is null and i.period_start = _start) then
      raise exception 'next_term_already_paid' using errcode = 'P0001';
    end if;
    select * into _invoice from public.subscription_invoices i
     where i.subscription_id = _sub.id and i.status = 'due' and i.subscription_pickup_id is null and i.period_start = _start
     order by i.created_at desc limit 1 for update;
    if found then
      update public.payments set status = 'failed' where invoice_id = _invoice.id and status = 'pending';
      update public.subscription_invoices
         set period_end = _end, amount_kobo = _term.total_kobo, plan_id = _plan.id,
             billing_period = _billing_period, monthly_price_kobo = _plan.monthly_price_kobo
       where id = _invoice.id returning * into _invoice;
    else
      insert into public.subscription_invoices (subscription_id, period_start, period_end, amount_kobo, status, plan_id, billing_period, monthly_price_kobo)
      values (_sub.id, _start, _end, _term.total_kobo, 'due', _plan.id, _billing_period, _plan.monthly_price_kobo)
      returning * into _invoice;
    end if;
  else
    -- New plan from today. Abandoned online checkouts for this customer are closed first.
    _kind := 'new';
    update public.payments set status = 'failed'
     where status = 'pending' and purpose = 'subscription'
       and invoice_id in (select i.id from public.subscription_invoices i join public.subscriptions s on s.id = i.subscription_id
                           where s.customer_id = _customer and s.status = 'pending');
    update public.subscription_invoices set status = 'void'
     where status = 'due' and subscription_id in (select id from public.subscriptions where customer_id = _customer and status = 'pending');
    update public.subscriptions set status = 'cancelled', updated_at = now() where customer_id = _customer and status = 'pending';
    _start := _today;
    _end := (_start + make_interval(months => _term.months))::date - 1;
    insert into public.subscriptions (customer_id, plan_id, billing_period, status, price_kobo, term_amount_kobo, current_period_start, current_period_end)
    values (_customer, _plan.id, _billing_period, 'pending', _plan.monthly_price_kobo, _term.total_kobo,
            _start::timestamp at time zone 'Africa/Lagos', (_end + 1)::timestamp at time zone 'Africa/Lagos')
    returning * into _sub;
    insert into public.subscription_invoices (subscription_id, period_start, period_end, amount_kobo, status, plan_id, billing_period, monthly_price_kobo)
    values (_sub.id, _start, _end, _term.total_kobo, 'due', _plan.id, _billing_period, _plan.monthly_price_kobo)
    returning * into _invoice;
  end if;

  _reference := 'LP-DESK-SUB-' || encode(extensions.gen_random_bytes(8), 'hex');
  insert into public.payments (invoice_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by)
  values (_invoice.id, _customer, 'subscription', 'payment', _mode, _term.total_kobo, _reference, 'pending', _money_point,
          left('Desk subscription: ' || _plan.name || ' (' || _billing_period || ')' || coalesce(' · ' || _n, ''), 300), auth.uid())
  returning id into _payment;
  update public.subscription_invoices set payment_id = _payment where id = _invoice.id;

  _settle := public.settle_online_payment(_reference, _mode, _term.total_kobo);
  if coalesce((_settle->>'needs_review')::boolean, false) then raise exception 'subscription_not_activated' using errcode = 'P0001'; end if;

  select * into _result from public.subscriptions where id = _sub.id;
  if _kind = 'new' and _result.status <> 'active' then raise exception 'subscription_not_activated' using errcode = 'P0001'; end if;

  insert into public.subscription_events (event, detail)
  values ('subscription_added_by_staff', jsonb_build_object(
    'subscription_id', _sub.id, 'customer_id', _customer, 'by', auth.uid(), 'kind', _kind, 'plan_id', _plan.id, 'billing_period', _billing_period, 'amount_kobo', _term.total_kobo,
    'mode', _mode, 'money_point_id', _money_point, 'reference', _reference, 'starts_on', _start, 'ends_on', _end));

  return jsonb_build_object('ok', true, 'kind', _kind, 'subscription_id', _sub.id, 'plan_name', _plan.name,
    'billing_period', _billing_period, 'amount_kobo', _term.total_kobo, 'starts_on', _start, 'ends_on', _end,
    'reference', _reference, 'customer_email', case when _profile.email like '%.invalid' or coalesce(_profile.is_walk_in, false) then null else _profile.email end);
end $$;

revoke all on function public.staff_add_subscription(uuid, text, text, text, uuid, text, text) from public, anon;
grant execute on function public.staff_add_subscription(uuid, text, text, text, uuid, text, text) to authenticated;

-- Customer lookup for the Add to subscription screen: money staff only, customers only (never staff).
create or replace function public.staff_find_customers(_q text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _term text := nullif(trim(coalesce(_q, '')), ''); _digits text;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _term is null or length(_term) < 2 then return '[]'::jsonb; end if;
  _digits := regexp_replace(_term, '\D', '', 'g');
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
             'email', case when p.email like '%.invalid' then null else p.email end,
             'walk_in', coalesce(p.is_walk_in, false),
             'active_plan', (select pl.name from public.subscriptions s join public.plans pl on pl.id = s.plan_id
                              where s.customer_id = p.id and s.status = 'active' and s.current_period_end > now() order by s.current_period_end desc limit 1),
             'plan_ends', (select s.current_period_end from public.subscriptions s
                            where s.customer_id = p.id and s.status = 'active' and s.current_period_end > now() order by s.current_period_end desc limit 1)) x
      from public.profiles p
     where not exists (select 1 from public.user_roles r where r.user_id = p.id)
       and coalesce(p.status, 'active') = 'active'
       and (p.full_name ilike '%' || _term || '%'
            or (length(_digits) >= 4 and regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') like '%' || _digits || '%')
            or (p.email not like '%.invalid' and p.email ilike '%' || _term || '%'))
     order by p.full_name limit 15) t), '[]'::jsonb);
end $$;

revoke all on function public.staff_find_customers(text) from public, anon;
grant execute on function public.staff_find_customers(text) to authenticated;

-- Allowance alerts: email + in-app message the first time a customer passes 80% and 100% of their monthly
-- pieces in a cycle. A marker row in subscription_events makes each alert fire once per cycle.
create or replace function private.subscription_allowance_alerts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  _sub public.subscriptions; _plan public.plans; _cycle record; _used integer; _limit integer; _pct numeric;
  _p public.profiles; _first text; _ends text; _th integer; _heading text; _lines jsonb; _body text; _key text;
begin
  if new.status in ('missed', 'skipped') then return null; end if;
  if new.pieces_counted is not distinct from old.pieces_counted and new.overage_pieces is not distinct from old.overage_pieces
     and new.excluded_pieces is not distinct from old.excluded_pieces then return null; end if;
  select * into _sub from public.subscriptions where id = new.subscription_id;
  if not found then return null; end if;
  select * into _plan from public.plans where id = _sub.plan_id;
  _limit := coalesce(_plan.pieces_per_month, 0);
  if _limit <= 0 then return null; end if;
  select * into _cycle from private.subscription_cycle(_sub.current_period_start, new.scheduled_for);
  select coalesce(sum(greatest(coalesce(sp.pieces_counted, 0) - coalesce(sp.overage_pieces, 0) - coalesce(sp.excluded_pieces, 0), 0)), 0)::integer
    into _used from public.subscription_pickups sp
   where sp.subscription_id = _sub.id and sp.scheduled_for >= _cycle.cycle_start and sp.scheduled_for < _cycle.cycle_end
     and sp.status not in ('missed', 'skipped');
  _key := (_cycle.cycle_start at time zone 'Africa/Lagos')::date::text;   -- the cycle's first day, one stable format
  _pct := case when coalesce(new.overage_pieces, 0) > 0 then 100 else round(_used * 100.0 / _limit, 1) end;
  if _pct < 80 then return null; end if;
  _th := case when _pct >= 100 then 100 else 80 end;
  if exists (select 1 from public.subscription_events where subscription_id = _sub.id and event = 'subscription_allowance_' || _th
               and detail->>'cycle' = _key) then return null; end if;

  insert into public.subscription_events (event, detail)
  values ('subscription_allowance_' || _th,
          jsonb_build_object('subscription_id', _sub.id, 'customer_id', _sub.customer_id,
                             'cycle', _key, 'used', least(_used, _limit), 'limit', _limit));
  if _th = 100 and not exists (select 1 from public.subscription_events where subscription_id = _sub.id and event = 'subscription_allowance_80'
                                 and detail->>'cycle' = _key) then
    insert into public.subscription_events (event, detail)
    values ('subscription_allowance_80', jsonb_build_object('subscription_id', _sub.id, 'customer_id', _sub.customer_id,
                                                            'cycle', _key, 'skipped', true));
  end if;

  select * into _p from public.profiles where id = _sub.customer_id;
  _first := coalesce(nullif(split_part(trim(coalesce(_p.full_name, '')), ' ', 1), ''), 'there');
  _ends := to_char((_cycle.cycle_end at time zone 'Africa/Lagos')::date, 'FMDD Mon YYYY');
  if _th = 100 then
    _heading := 'You have used all your ' || _plan.name || ' pieces for this month';
    _body := 'You have used all ' || _limit || ' pieces on your ' || _plan.name || ' plan. Your pieces reset on ' || _ends
             || '. Until then, extra clothes are billed at our normal prices before washing.';
    _lines := jsonb_build_array('Hello ' || _first || ',',
      'You have used all ' || _limit || ' pieces included in your ' || _plan.name || ' plan for this month.',
      'Your pieces reset on ' || _ends || '. Any clothes you send before then are billed as extra at our normal prices, and we start washing them once that bill is paid.',
      'If this happens often, a bigger plan may save you money. You can change your plan from your account, or call us on 09132584627.',
      'Thank you for choosing LaundryPoint.');
  else
    _heading := 'You have used 80% of your ' || _plan.name || ' pieces';
    _body := 'You have used ' || _used || ' of ' || _limit || ' pieces this month. ' || greatest(_limit - _used, 0) || ' left until ' || _ends || '.';
    _lines := jsonb_build_array('Hello ' || _first || ',',
      'You have used ' || _used || ' of the ' || _limit || ' pieces included in your ' || _plan.name || ' plan this month.',
      'You have ' || greatest(_limit - _used, 0) || ' pieces left until ' || _ends || '. Clothes above that are billed as extra at our normal prices.',
      'Questions? Call us on 09132584627.',
      'Thank you for choosing LaundryPoint.');
  end if;
  insert into public.user_notifications (user_id, title, body, kind) values (_sub.customer_id, _heading, _body, 'subscription');
  if _p.email is not null and _p.email not like '%.invalid' and not coalesce(_p.is_walk_in, false) then
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (_sub.customer_id, _p.email, 'custom_notice',
            jsonb_build_object('heading', _heading, 'lines', _lines, 'cta_url', 'https://laundrypoint.app/subscriptions/manage', 'cta_label', 'See my plan'),
            'sub-allowance-' || _sub.id || '-' || _key || '-' || _th)
    on conflict (idempotency_key) do nothing;
  end if;
  return null;
exception when others then
  -- An alert must never block counting clothes.
  raise warning 'subscription_allowance_alerts failed: %', sqlerrm;
  return null;
end $$;

revoke all on function private.subscription_allowance_alerts() from public, anon, authenticated;
drop trigger if exists subscription_pickups_allowance_alerts on public.subscription_pickups;
create trigger subscription_pickups_allowance_alerts
  after update of pieces_counted, overage_pieces, excluded_pieces, status on public.subscription_pickups
  for each row execute function private.subscription_allowance_alerts();
