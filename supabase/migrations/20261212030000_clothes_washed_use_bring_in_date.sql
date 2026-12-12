-- Owner, 12 Dec 2026: count clothes on the day they were first brought in.
-- Before: the day the order first reached 'received'. Walk-ins only reach 'received' after payment, so clothes dropped off
-- on 19-24 Nov but paid on 11 Dec were counted on 11 Dec, and unpaid walk-ins were not counted at all.
-- Now: hub drop-offs (walk-ins and plan drop-offs) count on the day the order was opened at the desk, once counted;
-- pickups and agent quick orders count on the day they first reached the hub ('received').
create or replace function private.washed_orders(_from date, _to date)
returns table (order_id uuid, arrived_on date, pieces integer)
language sql stable security definer set search_path = ''
as $$
  with o as (
    select o.id,
           case when (o.source = 'walk_in' and not coalesce(o.quick_order, false))
                  or (o.source = 'subscription' and exists (select 1 from public.subscription_pickups sp where sp.id = o.subscription_pickup_id and sp.hub_dropoff))
                then case when o.status <> 'agent_arrived' then (o.created_at at time zone 'Africa/Lagos')::date end
                else (select (min(e.created_at) at time zone 'Africa/Lagos')::date from public.order_events e
                       where e.order_id = o.id and e.event = 'status' and e.detail->>'to' = 'received') end as arrived_on
      from public.orders o
     where o.status <> 'cancelled'
  )
  select o.id, o.arrived_on,
         coalesce((select sum(oi.qty) from public.order_items oi where oi.order_id = o.id and oi.removed_at is null), 0)::integer
    from o
   where o.arrived_on between _from and _to
$$;
revoke all on function private.washed_orders(date, date) from public, anon, authenticated;
