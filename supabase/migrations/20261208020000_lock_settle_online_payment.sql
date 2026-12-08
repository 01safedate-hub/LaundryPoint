-- settle_online_payment marks a payment as paid. It must only be reachable from the payment webhooks and
-- pay-verify (service role, after the provider confirms the money). Two October migrations
-- (single_leg_return_delivery, lock_paid_return_delivery) had granted it to every signed-in user, which let a
-- customer settle their own pending payment without paying. Audit log checked on 2026-12-08: every online
-- payment so far was settled by the service role, so the hole was never used.
revoke all on function public.settle_online_payment(text, text, bigint) from public, anon, authenticated;
grant execute on function public.settle_online_payment(text, text, bigint) to service_role;
