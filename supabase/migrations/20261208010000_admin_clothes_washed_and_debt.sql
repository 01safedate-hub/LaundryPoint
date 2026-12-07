-- Super admin dashboard: clothes washed (day / week / month) and money still owed by customers.
--
-- "Washed" follows the rule the team target already used: an order's pieces count on the Lagos date it
-- FIRST reached the shop (status 'received'). Cancelled orders never count. Removed lines never count.
-- Debt uses private.order_amount_due, the same figure the Unpaid screen and the pay-later flow use.

-- One row per order that has reached the shop: when it first arrived and how many pieces it holds.
create or replace function private.washed_orders(_from date, _to date)
returns table (order_id uuid, arrived_on date, pieces integer)
language sql stable security definer set search_path = ''
as $$
  with first_in as (
    select e.order_id, (min(e.created_at) at time zone 'Africa/Lagos')::date as arrived_on
      from public.order_events e
     where e.event = 'status' and e.detail->>'to' = 'received'
     group by e.order_id
  )
  select f.order_id, f.arrived_on,
         coalesce((select sum(oi.qty) from public.order_items oi where oi.order_id = f.order_id and oi.removed_at is null), 0)::integer
    from first_in f
    join public.orders o on o.id = f.order_id
   where o.status <> 'cancelled' and f.arrived_on between _from and _to
$$;

-- Series for the chart: the last 14 days, 12 weeks (Monday start) or 12 months, oldest first.
create or replace function private.clothes_washed_series(_bucket text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _today date := (now() at time zone 'Africa/Lagos')::date; _step interval; _n int; _first date; _out jsonb;
begin
  if _bucket = 'day' then
    _step := interval '1 day'; _n := 14; _first := _today - 13;
  elsif _bucket = 'week' then
    _step := interval '1 week'; _n := 12; _first := date_trunc('week', _today)::date - 77;
  elsif _bucket = 'month' then
    _step := interval '1 month'; _n := 12; _first := (date_trunc('month', _today) - interval '11 months')::date;
  else
    raise exception 'invalid_bucket' using errcode = 'P0001';
  end if;
  with buckets as (
    select g::date as b_start, (g + _step - interval '1 day')::date as b_end
      from generate_series(_first::timestamp, _first::timestamp + _step * (_n - 1), _step) g
  ), w as (select * from private.washed_orders(_first, _today))
  select jsonb_build_object(
    'bucket', _bucket,
    'series', coalesce(jsonb_agg(jsonb_build_object(
        'start', b.b_start, 'end', least(b.b_end, _today),
        'pieces', coalesce((select sum(w.pieces) from w where w.arrived_on between b.b_start and b.b_end), 0),
        'orders', (select count(*) from w where w.arrived_on between b.b_start and b.b_end)
      ) order by b.b_start), '[]'::jsonb))
    into _out
    from buckets b;
  return _out;
end $$;

-- Customers' unpaid balances. Three groups, so the owner sees where the risk is:
--   released   : pay-later orders whose clothes have already gone back to the customer (highest risk)
--   pay_later  : pay-later orders still with us
--   at_desk    : counted orders with no payment and no pay-later yet (customer has not paid at the desk)
create or replace function private.debt_summary()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with d as (
    select o.id, o.order_no, o.status::text as status, o.source, o.pay_later_at, o.created_at, o.payment_claim is not null as claimed,
           c.full_name as customer, c.phone,
           private.order_amount_due(o) as due,
           case when o.pay_later_at is not null and o.status in ('out_for_delivery','delivered','closed') then 'released'
                when o.pay_later_at is not null then 'pay_later'
                else 'at_desk' end as kind
      from public.orders o join public.profiles c on c.id = o.customer_id
     where o.status <> 'cancelled'
       and (o.pay_later_at is not null or o.status = 'counted')
  )
  select jsonb_build_object(
    'total_kobo', coalesce(sum(due), 0),
    'orders', count(*),
    'by_kind', jsonb_build_object(
      'released',  jsonb_build_object('kobo', coalesce(sum(due) filter (where kind = 'released'), 0),  'orders', count(*) filter (where kind = 'released')),
      'pay_later', jsonb_build_object('kobo', coalesce(sum(due) filter (where kind = 'pay_later'), 0), 'orders', count(*) filter (where kind = 'pay_later')),
      'at_desk',   jsonb_build_object('kobo', coalesce(sum(due) filter (where kind = 'at_desk'), 0),   'orders', count(*) filter (where kind = 'at_desk'))),
    'claimed_kobo', coalesce(sum(due) filter (where claimed), 0),
    'top', coalesce((select jsonb_agg(t order by (t->>'amount_kobo')::bigint desc) from (
        select jsonb_build_object('id', x.id, 'order_no', x.order_no, 'customer', x.customer, 'phone', x.phone, 'status', x.status,
                                  'kind', x.kind, 'amount_kobo', x.due, 'since', coalesce(x.pay_later_at, x.created_at), 'claimed', x.claimed) t
          from d x where x.due > 0 order by x.due desc limit 10) s), '[]'::jsonb))
  from d where due > 0
$$;

create or replace function public.admin_clothes_washed(_bucket text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return private.clothes_washed_series(_bucket);
end $$;

create or replace function public.admin_debt_summary()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return private.debt_summary();
end $$;

revoke all on function private.washed_orders(date, date) from public, anon, authenticated;
revoke all on function private.clothes_washed_series(text) from public, anon, authenticated;
revoke all on function private.debt_summary() from public, anon, authenticated;
revoke all on function public.admin_clothes_washed(text) from public, anon;
revoke all on function public.admin_debt_summary() from public, anon;
grant execute on function public.admin_clothes_washed(text) to authenticated;
grant execute on function public.admin_debt_summary() to authenticated;
