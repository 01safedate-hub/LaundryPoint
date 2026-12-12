-- Owner, 12 Dec 2026: a plan can be switched on before payment (owner's decision, e.g. Ogogor). Its invoice stays "due".
-- The desk then records the payment later from "Waiting for payment"; the plan dates do not change.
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
  if _sub.customer_id = auth.uid() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _plan from public.plans where id = _sub.plan_id;

  -- Plan already switched on, payment still owed for the current term.
  if _sub.status = 'active' then
    select * into _inv from public.subscription_invoices
     where subscription_id = _sub.id and status = 'due' and subscription_pickup_id is null
       and period_start = (_sub.current_period_start at time zone 'Africa/Lagos')::date
     order by created_at desc limit 1 for update;
    if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
    _ref := 'LP-DESK-SUB-' || encode(extensions.gen_random_bytes(8), 'hex');
    insert into public.payments (invoice_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, paid_at, money_point_id, note, recorded_by)
    values (_inv.id, _sub.customer_id, 'subscription', 'payment', _mode, _inv.amount_kobo, _ref, 'success', now(), _money_point,
            left('Desk subscription (owed, plan already on): ' || _plan.name || coalesce(' · ' || _n, ''), 300), auth.uid())
    returning id into _pay;
    update public.subscription_invoices set status = 'paid', payment_id = _pay where id = _inv.id;
    insert into public.subscription_events (event, detail)
    values ('subscription_added_by_staff', jsonb_build_object('subscription_id', _sub.id, 'customer_id', _sub.customer_id, 'by', auth.uid(), 'kind', 'owed_paid',
            'plan_id', _plan.id, 'amount_kobo', _inv.amount_kobo, 'mode', _mode, 'money_point_id', _money_point, 'reference', _ref));
    perform private.xa_email_agent(_sub.customer_id, 'Payment received: thank you',
      jsonb_build_array('We have received ' || private.naira(_inv.amount_kobo) || ' for your ' || _plan.name || ' plan.', 'Payment reference: ' || _ref || '.'),
      'sub-owed-paid-' || _inv.id, '/subscriptions/manage');
    return jsonb_build_object('ok', true, 'plan_name', _plan.name, 'amount_kobo', _inv.amount_kobo,
      'starts_on', (_sub.current_period_start at time zone 'Africa/Lagos')::date, 'ends_on', (_sub.current_period_end at time zone 'Africa/Lagos')::date - 1, 'reference', _ref);
  end if;

  if _sub.status <> 'pending' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  select * into _term from private.plan_term_amount(_plan, _sub.billing_period);
  select * into _inv from public.subscription_invoices where subscription_id = _sub.id and status = 'due' and subscription_pickup_id is null
   order by created_at desc limit 1 for update;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;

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

create or replace function public.staff_pending_subscriptions() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_money_staff() and private.is_active()) then null else
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'customer', c.full_name, 'phone', c.phone, 'plan', p.name, 'billing_period', s.billing_period,
        'amount_kobo', i.amount_kobo, 'created_at', s.created_at, 'active', s.status = 'active',
        'by_desk', s.status = 'active' or exists (select 1 from public.subscription_events e where e.event = 'subscription_added_unpaid' and e.subscription_id = s.id))
        order by s.created_at desc)
      from public.subscriptions s join public.profiles c on c.id = s.customer_id join public.plans p on p.id = s.plan_id
      join lateral (select amount_kobo from public.subscription_invoices i where i.subscription_id = s.id and i.status = 'due' and i.subscription_pickup_id is null
                      and (s.status = 'pending' or i.period_start = (s.current_period_start at time zone 'Africa/Lagos')::date)
                     order by i.created_at desc limit 1) i on true
     where s.status in ('pending', 'active')), '[]'::jsonb) end
$$;
