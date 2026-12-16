-- Owner, 16 Dec 2026: external agent pay counts against the company the moment it is earned (weekly pay, referral
-- bonuses and adjustments credited to their balance), exactly like marketing agent commission. Their payouts are no
-- longer counted again as expenses in Company money.

-- In-house commission (earned so far, or worked out) + external agent earnings credited in the cycle.
create or replace function private.cc_commission(_s date) returns bigint
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _t bigint := 0; _p public.inhouse_agent_plans; _u int; _paid bigint; _adj bigint;
begin
  if exists (select 1 from public.inhouse_agent_periods where period_start = _s) then
    _t := coalesce((select sum(pay_kobo) from public.inhouse_agent_periods where period_start = _s and status <> 'cancelled'), 0);
  else
    for _p in select * from public.inhouse_agent_plans where active and first_period <= _e loop
      select coalesce(sum(units), 0), coalesce(sum(paid_kobo), 0) into _u, _paid from private.ia_period_orders(_p.user_id, greatest(_s, _p.first_period), _e);
      select coalesce(sum(diff_kobo), 0) into _adj from private.ia_pending_adjustments(_p.user_id);
      _t := _t + greatest(0, round((_paid + _adj) * private.ia_pct(_u) / 100))::bigint;
    end loop;
  end if;
  _t := _t + coalesce((select sum(amount_kobo) from public.external_agent_ledger
                        where kind in ('weekly_pay', 'referral_bonus', 'adjustment')
                          and (created_at at time zone 'Africa/Lagos')::date between _s and _e), 0);
  return _t;
end $$;
revoke all on function private.cc_commission(date) from public, anon, authenticated;

-- Payout expenses (marketing and external) are already counted above, so leave them out of "other expenses".
do $$
declare _src text;
begin
  select pg_get_functiondef('private.cc_figures(date)'::regprocedure) into _src;
  _src := replace(_src, 'coalesce(source_key, '''') not like ''ia-pay-%''', 'coalesce(source_key, '''') not like ''ia-pay-%'' and coalesce(source_key, '''') not like ''xa-payout-%''');
  execute _src;
  select pg_get_functiondef('public.company_board(date)'::regprocedure) into _src;
  _src := replace(_src, 'coalesce(x.source_key, '''') not like ''ia-pay-%''', 'coalesce(x.source_key, '''') not like ''ia-pay-%'' and coalesce(x.source_key, '''') not like ''xa-payout-%''');
  execute _src;
end $$;
revoke all on function private.cc_figures(date) from public, anon, authenticated;
revoke all on function public.company_board(date) from public, anon;
grant execute on function public.company_board(date) to authenticated;
