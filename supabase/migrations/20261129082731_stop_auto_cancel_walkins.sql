-- Applied to production on 2026-11-29 (owner request): walk-in orders are no longer auto-cancelled.
CREATE OR REPLACE FUNCTION public.expire_unpaid_bookings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare _n int;
begin
  -- Online bookings whose pickup fare was never paid (no clothes collected yet) still expire after 24h.
  update public.orders o set status = 'cancelled'
   where o.status = 'awaiting_fare_payment' and o.created_at < now() - interval '24 hours'
     and not exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'pending' and p.kind = 'payment' and p.created_at > now() - interval '30 minutes');
  get diagnostics _n = row_count;
  -- Walk-in orders are no longer auto-cancelled (removed 2026-11-29 at owner's request).
  update public.payments p set status = 'failed' where p.status = 'pending' and p.kind = 'payment' and exists (select 1 from public.orders o where o.id = p.order_id and o.status = 'cancelled');
  return _n;
end $function$;
