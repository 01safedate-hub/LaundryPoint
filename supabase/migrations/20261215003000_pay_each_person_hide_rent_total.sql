-- Owner, 15 Dec 2026:
--   * Pay salaries person by person from Profit and salaries. Each "Paid" records that person's savings and tells them
--     how much was set aside this cycle, their savings total, and that it is paid to them when they leave.
--     When everyone in the cycle is paid, the cycle is marked paid and the Salaries expense is booked.
--   * Staff see only the daily rent saving, never the cycle total (the super admin still sees both).
--   * Super admins (owners) are not asked to accept staff pay terms.

alter table public.company_cycle_salaries add column if not exists paid_at timestamptz;
alter table public.company_cycle_salaries add column if not exists reference text check (reference is null or length(reference) <= 120);

-- Pays one line (savings deposit + message). Caller has checked permissions and locked the cycle.
create or replace function private.cc_pay_line(_l public.company_cycle_salaries, _ref text) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare _c public.company_cycles; _bal bigint; _label text;
begin
  select * into _c from public.company_cycles where cycle_start = _l.cycle_start;
  _label := to_char(_c.cycle_start, 'FMDD Mon') || ' to ' || to_char(_c.cycle_end, 'FMDD Mon YYYY');
  perform set_config('lp.cycle_pay', '1', true);
  if _l.savings_kobo > 0 then
    insert into public.savings_entries (staff_id, kind, month, salary_kobo, pct, amount_kobo, take_home_kobo, reference, created_by)
    values (_l.user_id, 'deposit', date_trunc('month', _l.cycle_start)::date, _l.due_kobo, _l.savings_pct, _l.savings_kobo, _l.take_home_kobo, left(_ref, 120), auth.uid())
    on conflict do nothing;
  end if;
  update public.company_cycle_salaries set paid_at = now(), reference = left(_ref, 120) where cycle_start = _l.cycle_start and user_id = _l.user_id;
  _bal := private.savings_balance(_l.user_id);
  perform private.cc_email(_l.user_id, 'Salary paid: ' || private.naira(_l.take_home_kobo),
    jsonb_build_array(
      'We have paid your salary for ' || _label || ': ' || private.naira(_l.take_home_kobo) || ' to your bank account.',
      'Your salary this cycle was ' || private.naira(_l.due_kobo) || ' (' || _l.pct || '% of ' || private.naira(_l.full_kobo) || '). ' ||
        private.naira(_l.savings_kobo) || ' (' || _l.savings_pct || '%) was set aside as your savings.',
      'Your savings now total ' || private.naira(_bal) || '. They are paid to you in full when you resign (at the end of your notice) or leave.',
      'Payment reference: ' || _ref || '.'),
    'cc-paid-' || _l.cycle_start || '-' || _l.user_id, 'https://laundrypoint.app/staff/savings', 'Open my savings');
  return _l.savings_kobo;
end $$;

-- When every line of a cycle is paid: record the month, book the Salaries expense, mark the cycle paid.
create or replace function private.cc_finish_if_paid(_s date, _ref text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare _c public.company_cycles; _label text;
begin
  select * into _c from public.company_cycles where cycle_start = _s;
  if _c.salaries_paid_at is not null or exists (select 1 from public.company_cycle_salaries where cycle_start = _s and paid_at is null) then return false; end if;
  _label := to_char(_c.cycle_start, 'FMDD Mon') || ' to ' || to_char(_c.cycle_end, 'FMDD Mon YYYY');
  perform set_config('lp.cycle_pay', '1', true);
  insert into public.salary_months (month, total_salary_kobo, total_saved_kobo, confirmed_by, confirmed_at)
  values (date_trunc('month', _s)::date, _c.salary_due_kobo,
          coalesce((select sum(savings_kobo) from public.company_cycle_salaries where cycle_start = _s), 0), auth.uid(), now())
  on conflict (month) do nothing;
  perform private.post_cost('salaries-cycle-' || _s, 'Salaries',
    'Salaries for ' || _label || ' (' || _c.headcount || ' staff, ' || _c.salary_pct || '%)', _c.salary_due_kobo, _c.cycle_end);
  update public.company_cycles set salaries_paid_at = now(), salaries_paid_by = auth.uid(), reference = left(_ref, 120) where cycle_start = _s;
  return true;
end $$;

create or replace function public.admin_cycle_pay_person(_cycle date, _user uuid, _reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(_cycle); _l public.company_cycle_salaries; _ref text := nullif(btrim(coalesce(_reference, '')), ''); _done boolean;
begin
  perform private.require_super_admin();
  if _ref is null or length(_ref) < 3 then raise exception 'reference_required' using errcode = 'P0001'; end if;
  perform 1 from public.company_cycles where cycle_start = _s for update;
  if not found then raise exception 'cycle_not_closed' using errcode = 'P0001'; end if;
  select * into _l from public.company_cycle_salaries where cycle_start = _s and user_id = _user for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if _l.paid_at is not null then raise exception 'salaries_already_paid' using errcode = 'P0001'; end if;
  perform private.cc_pay_line(_l, _ref);
  _done := private.cc_finish_if_paid(_s, _ref);
  return jsonb_build_object('ok', true, 'savings_total_kobo', private.savings_balance(_user), 'cycle_done', _done);
end $$;

-- Pay everyone still unpaid in one go.
create or replace function public.admin_cycle_mark_paid(_cycle date, _reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare _s date := private.ia_period_start(_cycle); _c public.company_cycles; _l public.company_cycle_salaries; _saved bigint := 0;
        _ref text := nullif(btrim(coalesce(_reference, '')), '');
begin
  perform private.require_super_admin();
  select * into _c from public.company_cycles where cycle_start = _s for update;
  if not found then raise exception 'cycle_not_closed' using errcode = 'P0001'; end if;
  if _c.salaries_paid_at is not null then raise exception 'salaries_already_paid' using errcode = 'P0001'; end if;
  if _ref is null or length(_ref) < 3 then raise exception 'reference_required' using errcode = 'P0001'; end if;
  for _l in select * from public.company_cycle_salaries where cycle_start = _s and paid_at is null for update loop
    _saved := _saved + private.cc_pay_line(_l, _ref);
  end loop;
  perform private.cc_finish_if_paid(_s, _ref);
  return jsonb_build_object('ok', true, 'saved_kobo', _saved);
end $$;

-- Closing email: no rent total for staff.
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
        'Money in: ' || private.naira((_f->>'revenue_kobo')::bigint) || '. Costs: ' || private.naira((_f->>'costs_kobo')::bigint) ||
          ' (the daily rent saving, salaries ' || private.naira((_f->>'salary_full_kobo')::bigint) ||
          ', agent commission ' || private.naira((_f->>'commission_kobo')::bigint) || ', other expenses ' || private.naira((_f->>'expenses_kobo')::bigint) || ').',
        case when _profit >= 0 then 'Result: ' || private.naira(_profit) || ' profit. Everyone gets 100% of their salary.'
             else 'Result: ' || private.naira(-_profit) || ' loss. Everyone gets ' || _pct || '% of their salary this time.' end,
        'Your salary: ' || private.naira(_due) || ' (' || _pct || '% of ' || private.naira(_r.full_kobo) || '). Savings (' || _r.savings_pct || '%): ' || private.naira(_sav) || '. You will receive ' || private.naira(_due - _sav) || '.',
        'You will get another message when it has been paid. Every expense, with its receipt, is in Company money.'),
      'cc-close-' || _s || '-' || _r.user_id);
  end loop;
  update public.company_cycles set salary_due_kobo = _tot where cycle_start = _s;
  return jsonb_build_object('cycle_start', _s, 'result', case when _profit >= 0 then 'profit' else 'loss' end, 'pct', _pct, 'people', _n, 'total_kobo', _tot);
end $$;

-- Staff board without the cycle rent total.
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
    'history', coalesce((select jsonb_agg(jsonb_build_object('cycle_start', cycle_start, 'cycle_end', cycle_end, 'revenue_kobo', revenue_kobo,
        'costs_kobo', rent_kobo + salary_full_kobo + commission_kobo + expenses_kobo, 'profit_kobo', profit_kobo, 'result', result,
        'salary_pct', salary_pct, 'salaries_paid_at', salaries_paid_at) order by cycle_start desc)
      from (select * from public.company_cycles order by cycle_start desc limit 12) h), '[]'::jsonb));
  if not _admin then _out := _out - 'rent_kobo' - 'rent_accrued_kobo'; end if;
  return _out;
end $$;

-- Pay terms: daily rent saving only; owners (super admins) have no staff pay terms.
create or replace function private.pay_terms_kinds(_u uuid) returns text[]
language sql stable security definer set search_path = ''
as $$
  select case when exists (select 1 from public.user_roles where user_id = _u and role = 'super_admin') then array[]::text[] else
    array_remove(array[
      case when exists (select 1 from public.user_roles where user_id = _u and role not in ('delivery_agent', 'commission_agent', 'super_admin')) then 'salary' end,
      case when exists (select 1 from public.user_roles where user_id = _u and role = 'delivery_agent') then 'commission' end], null) end
$$;

create or replace function public.my_pay_terms() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _u uuid := auth.uid(); _v text := private.cc_cfg()->>'terms_version'; _a public.pay_terms_acceptances; _r record;
begin
  if _u is null or not private.is_staff() then raise exception 'not_staff' using errcode = 'P0001'; end if;
  select * into _a from public.pay_terms_acceptances where user_id = _u and version = _v;
  select * into _r from public.staff_pay where user_id = _u;
  return jsonb_build_object('version', _v, 'kinds', to_jsonb(private.pay_terms_kinds(_u)), 'accepted_at', _a.accepted_at,
    'needed', cardinality(private.pay_terms_kinds(_u)) > 0 and _a.user_id is null,
    'salary_kobo', case when _r.active then _r.base_salary_kobo end, 'savings_pct', coalesce(_r.savings_pct, 10),
    'loss_pct', coalesce((private.cc_cfg()->>'loss_pct')::int, 50),
    'rent_day_kobo', (private.cc_figures(private.cc_current())->>'rent_per_day_kobo')::bigint, 'scale', private.ia_cfg()->'scale');
end $$;

do $$
declare f text;
begin
  foreach f in array array['private.cc_pay_line(public.company_cycle_salaries, text)', 'private.cc_finish_if_paid(date, text)', 'private.pay_terms_kinds(uuid)']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  foreach f in array array['public.admin_cycle_pay_person(date, uuid, text)', 'public.admin_cycle_mark_paid(date, text)', 'public.admin_cycle_close(date)',
    'public.company_board(date)', 'public.my_pay_terms()']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;
