-- Owner, 12 Dec 2026: agents no longer record clothes themselves. Clients bring clothes to the hub and the desk counts them.
-- New quick orders are refused; quick orders already open can still be finished or cancelled. Admin can switch it back on.
-- Also applied by hand the same day: old salary, weekly bonus and old commission stopped for the 6 delivery agents on target pay
-- (staff_pay.active = false, earns_weekly_bonus = false).
insert into public.settings (key, value) values ('quick_orders', '{"enabled": false}'::jsonb)
on conflict (key) do update set value = '{"enabled": false}'::jsonb;

do $$ declare d text; begin
  d := pg_get_functiondef('public.agent_quick_order_start'::regproc);
  if position('quick_orders_off' in d) = 0 then
    d := replace(d, $r$  if not public.quick_order_gate() then raise exception 'quick_order_not_allowed' using errcode = 'P0001'; end if;$r$,
      $r$  if not coalesce((select (value->>'enabled')::boolean from public.settings where key = 'quick_orders'), true) then raise exception 'quick_orders_off' using errcode = 'P0001'; end if;
  if not public.quick_order_gate() then raise exception 'quick_order_not_allowed' using errcode = 'P0001'; end if;$r$);
    if position('quick_orders_off' in d) = 0 then raise exception 'patch_failed'; end if;
    execute d;
  end if;
end $$;
