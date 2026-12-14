-- Owner, 15 Dec 2026:
--   * Rent saving is recorded as an expense EVERY DAY (₦150,000 ÷ days in the cycle; the last day takes the remainder so
--     each cycle totals exactly ₦150,000). It counts toward break-even as it is recorded, not all on day one.
--     From the cycle that started on 10 Dec 2026. The ₦150,000 booked on 10 Dec is voided and replaced by daily entries.
--   * "Money in" is what the company keeps: client payments minus marketing agent commission. Commission is no longer
--     listed as a separate cost (same result, clearer).

update public.settings set value = jsonb_set(value, '{rent,daily_from}', '"2026-12-10"'::jsonb) where key = 'scheduled_costs';

-- The monthly booking stops where daily booking starts.
create or replace function public.post_scheduled_costs() returns integer language plpgsql security definer set search_path = ''
as $$
declare _c jsonb := coalesce((select value from public.settings where key = 'scheduled_costs'), '{}'::jsonb); _r jsonb; _s jsonb;
        _today date := private.today_lagos(); _start date; _months int; _total bigint; _each bigint; _k int; _on date; _n int := 0;
        _m date; _pay int; _sum bigint; _cnt int; _daily date;
begin
  _r := _c->'rent';
  if _r is not null then
    _start := (_r->>'start')::date; _months := (_r->>'months')::int; _total := (_r->>'total_kobo')::bigint; _each := _total / _months;
    _daily := nullif(_r->>'daily_from', '')::date;
    for _k in 0 .. _months - 1 loop
      _on := (_start + make_interval(months => _k))::date;
      exit when _on > _today or (_daily is not null and _on >= _daily);
      if private.post_cost('rent-' || _start || '-' || _k, 'Rent',
           coalesce(_r->>'label', 'Rent') || ': month ' || (_k + 1) || ' of ' || _months || ' (' || to_char(_on, 'FMDD Mon YYYY') || ' – ' || to_char((_on + interval '1 month')::date - 1, 'FMDD Mon YYYY') || ')',
           case when _k = _months - 1 then _total - _each * (_months - 1) else _each end, _on) then _n := _n + 1; end if;
    end loop;
  end if;
  _s := _c->'salaries';
  if coalesce((_s->>'enabled')::boolean, false) then
    _pay := coalesce((_s->>'payday')::int, 10);
    _m := (_s->>'first_month')::date;
    while (_m + interval '1 month')::date + (_pay - 1) <= _today loop
      select coalesce(sum(base_salary_kobo), 0), count(*) into _sum, _cnt from public.staff_pay where active and coalesce(base_salary_kobo, 0) > 0;
      if private.post_cost('salaries-' || to_char(_m, 'YYYY-MM'), 'Salaries',
           'Salaries for ' || to_char(_m, 'FMMonth YYYY') || ' (' || _cnt || ' staff on salary)', _sum, (_m + interval '1 month')::date + (_pay - 1)) then _n := _n + 1; end if;
      _m := (_m + interval '1 month')::date;
    end loop;
  end if;
  return _n;
end $$;
revoke all on function public.post_scheduled_costs() from public, anon, authenticated;

-- One day's rent saving.
create or replace function private.post_rent_day(_d date) returns boolean language plpgsql security definer set search_path = ''
as $$
declare _from date := nullif((select value->'rent'->>'daily_from' from public.settings where key = 'scheduled_costs'), '')::date;
        _s date := private.ia_period_start(_d); _e date := private.ia_period_end(private.ia_period_start(_d)); _days int; _total bigint := private.cc_rent(); _each bigint; _amt bigint;
begin
  if _from is null or _s < _from or _total <= 0 then return false; end if;
  if exists (select 1 from public.company_cycles where cycle_start = _s) then return false; end if;
  _days := _e - _s + 1; _each := _total / _days;
  _amt := case when _d = _e then _total - _each * (_days - 1) else _each end;
  return private.post_cost('rent-day-' || _d, 'Rent',
    'Rent saving for ' || to_char(_d, 'FMDD Mon YYYY') || ' (' || private.naira(_amt) || ' set aside today toward the shop rent)', _amt, _d);
end $$;

-- Books every day up to today that is missing. Safe to run any number of times.
create or replace function public.post_rent_days() returns integer language plpgsql security definer set search_path = ''
as $$
declare _from date := nullif((select value->'rent'->>'daily_from' from public.settings where key = 'scheduled_costs'), '')::date; _d date; _n int := 0;
begin
  if _from is null then return 0; end if;
  for _d in select generate_series(greatest(_from, private.today_lagos() - 40), private.today_lagos(), interval '1 day')::date loop
    if private.post_rent_day(_d) then _n := _n + 1; end if;
  end loop;
  return _n;
end $$;
revoke all on function private.post_rent_day(date) from public, anon, authenticated;
revoke all on function public.post_rent_days() from public, anon, authenticated;
select cron.schedule('rent-saving-daily', '10 23 * * *', 'select public.post_rent_days()');

-- Replace the ₦150,000 booked on 10 Dec with daily entries.
update public.expenses set status = 'voided', voided_at = now(), void_reason = 'Replaced by the daily rent saving (one entry per day from 10 Dec 2026).'
 where source_key = 'rent-2026-11-10-1' and status = 'approved';
select public.post_rent_days();

-- Figures: rent = what has been set aside so far; money in = what the company keeps after agent commission.
create or replace function private.cc_figures(_s date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _e date := private.ia_period_end(_s); _today date := private.today_lagos(); _days int; _gone int;
        _rev bigint; _rent bigint; _rent_full bigint := private.cc_rent(); _sal bigint; _hc int; _com bigint; _exp bigint; _costs bigint; _profit bigint;
        _units bigint; _val bigint; _wu bigint; _wv bigint; _avg numeric; _net numeric; _need int; _prev numeric; _pcom numeric; _pprofit bigint;
        _c public.company_cycles; _rentcat uuid := (select id from public.expense_categories where name = 'Rent');
        _salcat uuid := (select id from public.expense_categories where name = 'Salaries');
begin
  _days := _e - _s + 1;
  _gone := greatest(0, least(_days, _today - _s + 1));
  select * into _c from public.company_cycles where cycle_start = _s;
  select coalesce(sum(gross_kobo - refunded_kobo), 0) into _rev from public.daily_sales_summary where day between _s and _e;
  if _c.cycle_start is not null then
    _sal := _c.salary_full_kobo; _hc := _c.headcount; _com := _c.commission_kobo; _rent := _c.rent_kobo;
  else
    select coalesce(sum(full_kobo), 0), count(*) into _sal, _hc from private.salary_roster();
    _com := private.cc_commission(_s);
    select coalesce(sum(amount_kobo), 0) into _rent from public.expenses where status = 'approved' and category_id = _rentcat and spent_on between _s and _e;
  end if;
  select coalesce(sum(amount_kobo), 0) into _exp from public.expenses
   where status = 'approved' and spent_on between _s and _e
     and category_id is distinct from _rentcat and category_id is distinct from _salcat and coalesce(source_key, '') not like 'ia-pay-%';
  _costs := _rent + _sal + _com + _exp;
  _profit := _rev - _costs;
  select units, value_kobo into _units, _val from private.cc_paid_items(_s, _e);
  if _units >= 30 then _avg := _val::numeric / _units;
  else select units, value_kobo into _wu, _wv from private.cc_paid_items(_today - 60, _today); _avg := case when _wu > 0 then _wv::numeric / _wu end; end if;
  _net := case when _avg is null then null when _rev > 0 then _avg * greatest(0.05, 1 - _com::numeric / _rev) else _avg end;
  _need := case when _profit >= 0 then 0 when _net is null or _net <= 0 then null else ceil((-_profit) / _net)::int end;
  if _gone > 0 then
    _prev := _rev::numeric * _days / _gone; _pcom := _com::numeric * _days / _gone;
    _pprofit := round(_prev - greatest(_rent, case when _c.cycle_start is null then _rent_full else _rent end) - _sal - _pcom - _exp)::bigint;
  end if;
  return jsonb_build_object(
    'cycle_start', _s, 'cycle_end', _e, 'days', _days, 'days_gone', _gone, 'days_left', greatest(0, _e - _today), 'over', _e < _today,
    'revenue_kobo', _rev, 'company_revenue_kobo', _rev - _com,
    'rent_kobo', _rent, 'rent_full_kobo', _rent_full, 'rent_per_day_kobo', round(_rent_full::numeric / _days)::bigint, 'rent_accrued_kobo', _rent,
    'salary_full_kobo', _sal, 'salary_half_kobo', round(_sal * (100 - coalesce((private.cc_cfg()->>'loss_pct')::int, 50)) / 100.0)::bigint,
    'headcount', _hc, 'commission_kobo', _com, 'expenses_kobo', _exp, 'costs_kobo', _costs, 'company_costs_kobo', _costs - _com, 'profit_kobo', _profit,
    'clothes', _units, 'avg_item_kobo', round(_avg)::bigint, 'net_item_kobo', round(_net)::bigint, 'clothes_needed', _need,
    'projected_profit_kobo', _pprofit, 'loss_pct', coalesce((private.cc_cfg()->>'loss_pct')::int, 50),
    'closed', _c.cycle_start is not null, 'result', _c.result, 'salary_pct', _c.salary_pct,
    'closed_at', _c.closed_at, 'salaries_paid_at', _c.salaries_paid_at);
end $$;
revoke all on function private.cc_figures(date) from public, anon, authenticated;

-- Staff board: hide the cycle rent total; history shows money the company kept.
create or replace function public.company_board(_cycle date default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _s date; _e date; _me public.company_cycle_salaries; _r record; _admin boolean := private.is_super_admin();
        _rentcat uuid := (select id from public.expense_categories where name = 'Rent');
        _salcat uuid := (select id from public.expense_categories where name = 'Salaries');
        _out jsonb;
begin
  if not private.is_staff() or not (private.sees_company_money() or (_admin and private.is_active())) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  _s := case when _cycle is null then private.cc_current() else private.ia_period_start(_cycle) end;
  _e := private.ia_period_end(_s);
  select * into _r from private.salary_roster() x where x.user_id = auth.uid();
  select * into _me from public.company_cycle_salaries where cycle_start = _s and user_id = auth.uid();
  _out := private.cc_figures(_s) || jsonb_build_object(
    'current_cycle', private.cc_current(), 'admin', _admin,
    'me', case when _r.user_id is null and _me.user_id is null then null else jsonb_build_object(
       'full_kobo', coalesce(_me.full_kobo, _r.full_kobo), 'savings_pct', coalesce(_me.savings_pct, _r.savings_pct),
       'pct', _me.pct, 'due_kobo', _me.due_kobo, 'savings_kobo', _me.savings_kobo, 'take_home_kobo', _me.take_home_kobo, 'paid_at', _me.paid_at,
       'savings_total_kobo', private.savings_balance(auth.uid())) end,
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'category', c.name, 'spent_on', x.spent_on,
        'amount_kobo', x.amount_kobo, 'note', x.decision_note, 'auto', x.source_key is not null,
        'proofs', coalesce((select jsonb_agg(jsonb_build_object('id', ev.id, 'kind', ev.kind, 'path', ev.storage_path) order by ev.created_at)
                              from public.evidence ev where ev.expense_id = x.id), '[]'::jsonb)) order by x.spent_on desc, x.created_at desc)
      from public.expenses x left join public.expense_categories c on c.id = x.category_id
     where x.status = 'approved' and x.spent_on between _s and _e
       and x.category_id is distinct from _rentcat and x.category_id is distinct from _salcat and coalesce(x.source_key, '') not like 'ia-pay-%'), '[]'::jsonb),
    'rent_days', coalesce((select jsonb_agg(jsonb_build_object('spent_on', x.spent_on, 'amount_kobo', x.amount_kobo) order by x.spent_on desc)
      from public.expenses x where x.status = 'approved' and x.category_id = _rentcat and x.spent_on between _s and _e and coalesce(x.source_key, '') like 'rent-day-%'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('cycle_start', cycle_start, 'cycle_end', cycle_end, 'revenue_kobo', revenue_kobo - commission_kobo,
        'costs_kobo', rent_kobo + salary_full_kobo + expenses_kobo, 'profit_kobo', profit_kobo, 'result', result,
        'salary_pct', salary_pct, 'salaries_paid_at', salaries_paid_at) order by cycle_start desc)
      from (select * from public.company_cycles order by cycle_start desc limit 12) h), '[]'::jsonb));
  if not _admin then _out := _out - 'rent_full_kobo'; end if;
  return _out;
end $$;

-- Closing email: money the company kept, then costs.
create or replace function public.admin_cycle_close(_cycle date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(_cycle); _f jsonb; _profit bigint; _pct smallint; _r record; _due bigint; _sav bigint; _tot bigint := 0; _n int := 0;
        _label text;
begin
  perform private.require_super_admin();
  if _cycle is null or _s < (private.cc_cfg()->>'first_cycle')::date then raise exception 'invalid_cycle' using errcode = 'P0001'; end if;
  if private.ia_period_end(_s) >= private.today_lagos() then raise exception 'cycle_not_over' using errcode = 'P0001'; end if;
  if exists (select 1 from public.company_cycles where cycle_start = _s) then raise exception 'cycle_already_closed' using errcode = 'P0001'; end if;
  if exists (select 1 from public.expenses where status = 'pending' and spent_on between _s and private.ia_period_end(_s)) then
    raise exception 'pending_expenses_in_cycle' using errcode = 'P0001';
  end if;
  perform public.post_rent_days();
  _f := private.cc_figures(_s);
  _profit := (_f->>'profit_kobo')::bigint;
  _pct := case when _profit >= 0 then 100 else 100 - (_f->>'loss_pct')::int end;
  _label := to_char(_s, 'FMDD Mon') || ' to ' || to_char(private.ia_period_end(_s), 'FMDD Mon YYYY');
  insert into public.company_cycles (cycle_start, cycle_end, revenue_kobo, rent_kobo, salary_full_kobo, commission_kobo, expenses_kobo, profit_kobo,
                                     result, salary_pct, salary_due_kobo, headcount, clothes, closed_by)
  values (_s, private.ia_period_end(_s), (_f->>'revenue_kobo')::bigint, (_f->>'rent_kobo')::bigint, (_f->>'salary_full_kobo')::bigint,
          (_f->>'commission_kobo')::bigint, (_f->>'expenses_kobo')::bigint, _profit, case when _profit >= 0 then 'profit' else 'loss' end,
          _pct, 0, (_f->>'headcount')::int, coalesce((_f->>'clothes')::int, 0), auth.uid());
  for _r in select * from private.salary_roster() loop
    _due := round(_r.full_kobo * _pct / 100.0)::bigint;
    _sav := round(_due * _r.savings_pct / 100.0)::bigint;
    insert into public.company_cycle_salaries (cycle_start, user_id, job_title, full_kobo, pct, due_kobo, savings_pct, savings_kobo, take_home_kobo)
    values (_s, _r.user_id, _r.job_title, _r.full_kobo, _pct, _due, _r.savings_pct, _sav, _due - _sav);
    _tot := _tot + _due; _n := _n + 1;
    perform private.cc_email(_r.user_id,
      case when _profit >= 0 then 'We closed ' || _label || ' in profit: full salary' else 'We closed ' || _label || ' at a loss: half salary' end,
      jsonb_build_array(
        'Money the company made: ' || private.naira((_f->>'company_revenue_kobo')::bigint) || ' (after marketing agent commission). Costs: ' ||
          private.naira((_f->>'company_costs_kobo')::bigint) || ' (daily rent saving, salaries ' || private.naira((_f->>'salary_full_kobo')::bigint) ||
          ', other expenses ' || private.naira((_f->>'expenses_kobo')::bigint) || ').',
        case when _profit >= 0 then 'Result: ' || private.naira(_profit) || ' profit. Everyone gets 100% of their salary.'
             else 'Result: ' || private.naira(-_profit) || ' loss. Everyone gets ' || _pct || '% of their salary this time.' end,
        'Your salary: ' || private.naira(_due) || ' (' || _pct || '% of ' || private.naira(_r.full_kobo) || '). Savings (' || _r.savings_pct || '%): ' || private.naira(_sav) || '. You will receive ' || private.naira(_due - _sav) || '.',
        'You will get another message when it has been paid. Every expense, with its receipt, is in Company money.'),
      'cc-close-' || _s || '-' || _r.user_id);
  end loop;
  update public.company_cycles set salary_due_kobo = _tot where cycle_start = _s;
  return jsonb_build_object('cycle_start', _s, 'result', case when _profit >= 0 then 'profit' else 'loss' end, 'pct', _pct, 'people', _n, 'total_kobo', _tot);
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.company_board(date)', 'public.admin_cycle_close(date)']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
