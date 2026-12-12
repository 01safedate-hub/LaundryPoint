-- Owner, 12 Dec 2026:
--   * Bliss gets an email at the end of each day listing every order that is still owed (order number, customer, phone,
--     amount, how long), so nothing old is forgotten.
--   * Desk staff can cancel an old unpaid order that is not real (never came in, duplicate, test). A reason is required,
--     nothing may have been paid, and the clothes must not be washed yet. Admin is emailed about every cancel.

insert into public.settings (key, value) values ('owed_digest', '{"recipients": ["blissnwakor@gmail.com"]}'::jsonb) on conflict (key) do nothing;

-- Every order a customer still owes money on (subscription orders are billed through the plan and left out).
create or replace function private.owed_orders() returns table (
  id uuid, order_no bigint, customer text, phone text, status text, source text, quick boolean, pay_later boolean,
  due_kobo bigint, since timestamptz, days integer, can_cancel boolean)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.order_no, c.full_name, c.phone, o.status::text, o.source::text, coalesce(o.quick_order, false), o.pay_later_at is not null,
         private.order_amount_due(o), o.created_at,
         (private.today_lagos() - (o.created_at at time zone 'Africa/Lagos')::date)::int,
         o.status in ('agent_arrived', 'counted', 'count_confirmed', 'received')
           and not exists (select 1 from public.payments p where p.order_id = o.id and p.status in ('success', 'pending'))
    from public.orders o join public.profiles c on c.id = o.customer_id
   where o.status <> 'cancelled' and o.source <> 'subscription'
     and (o.pay_later_at is not null or o.status in ('counted', 'count_confirmed'))
     and o.items_total_kobo > 0
     and private.order_amount_due(o) > 0
$$;
revoke all on function private.owed_orders() from public, anon, authenticated;

create or replace function public.staff_owed_orders() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_money_staff() and private.is_active()) then null else
    coalesce((select jsonb_agg(to_jsonb(x) order by x.days desc, x.order_no) from private.owed_orders() x), '[]'::jsonb) end
$$;

create or replace function public.desk_cancel_unpaid_order(_order uuid, _reason text) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _o public.orders; _r text := nullif(trim(coalesce(_reason, '')), ''); _who text; _client text; _due bigint;
begin
  if not private.is_shift_manager() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _r is null or length(_r) < 5 then raise exception 'note_required' using errcode = 'P0001'; end if;
  select * into _o from public.orders where id = _order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0001'; end if;
  if _o.status = 'cancelled' then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if _o.source = 'subscription' then raise exception 'not_for_subscription' using errcode = 'P0001'; end if;
  if _o.status not in ('agent_arrived', 'counted', 'count_confirmed', 'received') then raise exception 'already_washed' using errcode = 'P0001'; end if;
  if exists (select 1 from public.payments where order_id = _order and status in ('success', 'pending')) then raise exception 'has_payment' using errcode = 'P0001'; end if;
  _due := private.order_amount_due(_o);
  update public.orders set status = 'cancelled' where id = _order;
  insert into public.order_events (order_id, actor_id, event, detail) values (_order, auth.uid(), 'cancelled_by_staff', jsonb_build_object('note', left(_r, 300), 'unpaid_kobo', _due));
  select full_name into _who from public.profiles where id = auth.uid();
  select full_name into _client from public.profiles where id = _o.customer_id;
  perform private.xa_notify('notify_admin', 'Order #' || _o.order_no || ' cancelled by ' || coalesce(_who, 'staff'),
    jsonb_build_array(coalesce(_who, 'Staff') || ' cancelled order #' || _o.order_no || ' for ' || coalesce(_client, 'a customer') || ' (' || private.naira(_due) || ' unpaid).',
      'Reason: ' || left(_r, 300)), 'cancel-unpaid-' || _order);
  return jsonb_build_object('ok', true);
end $$;

-- End-of-day email: every owed order, oldest first.
create or replace function public.send_owed_digest() returns integer language plpgsql security definer set search_path = ''
as $$
declare _rows jsonb; _n int; _total bigint; _lines jsonb := '[]'::jsonb; _more text; _e text; _i int := 0; r record;
begin
  select count(*), coalesce(sum(due_kobo), 0) into _n, _total from private.owed_orders();
  if _n = 0 then return 0; end if;
  _lines := _lines || to_jsonb(_n || ' order' || case when _n = 1 then '' else 's' end || ' still owe us ' || private.naira(_total) || '. Oldest first:');
  for r in select * from private.owed_orders() order by days desc, order_no limit 5 loop
    _lines := _lines || to_jsonb('#' || r.order_no || ' · ' || coalesce(r.customer, 'Customer') || coalesce(' · ' || r.phone, '') || ' · ' || private.naira(r.due_kobo)
      || ' · ' || case when r.days = 0 then 'today' else r.days || ' day' || case when r.days = 1 then '' else 's' end end
      || ' · ' || case when r.pay_later then 'pay later' when r.status = 'counted' then 'counted, not paid' else replace(r.status, '_', ' ') end);
  end loop;
  if _n > 5 then
    select string_agg('#' || order_no, ', ' order by days desc, order_no) into _more from (select * from private.owed_orders() order by days desc, order_no offset 5) x;
    _lines := _lines || to_jsonb('Also owing: ' || _more || '.');
  end if;
  _lines := _lines || to_jsonb('For each one: call the customer and record the payment, or if the order is not real (never came in, duplicate or test), open Unpaid orders and cancel it with a reason.'::text);
  for _e in select distinct lower(trim(x)) from jsonb_array_elements_text(coalesce((select value->'recipients' from public.settings where key = 'owed_digest'), '[]'::jsonb)) x where trim(x) like '%@%.%' loop
    insert into public.email_outbox (user_id, to_email, template, payload, idempotency_key)
    values (null, _e, 'custom_notice', jsonb_build_object('heading', 'Still owed today: ' || _n || ' order' || case when _n = 1 then '' else 's' end || ', ' || private.naira(_total),
      'lines', _lines, 'cta_url', 'https://laundrypoint.app/staff/unpaid', 'cta_label', 'Open Unpaid orders'), 'owed-digest-' || private.today_lagos() || '-' || _e)
    on conflict (idempotency_key) do nothing;
    _i := _i + 1;
  end loop;
  return _i;
end $$;
revoke all on function public.send_owed_digest() from public, anon, authenticated;
-- 18:47 Lagos every day.
select cron.schedule('owed-orders-daily-digest', '47 17 * * *', 'select public.send_owed_digest()');

revoke all on function public.staff_owed_orders(), public.desk_cancel_unpaid_order(uuid, text) from public, anon;
grant execute on function public.staff_owed_orders(), public.desk_cancel_unpaid_order(uuid, text) to authenticated;
