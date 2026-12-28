-- Catch expenses recorded twice, and publish the price list for the downloadable pictures.
alter table public.expenses add column if not exists duplicate_note text;

create or replace function private.expense_matches(_amount bigint, _date date, _skip uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'label', e.label, 'spent_on', e.spent_on, 'status', e.status,
      'by', case when e.entered_by is null then 'the system' else coalesce(p.full_name, 'staff') end) order by e.spent_on desc), '[]'::jsonb)
    from public.expenses e left join public.profiles p on p.id = e.entered_by
   where e.amount_kobo = _amount and e.spent_on between _date - 2 and _date + 2 and e.status in ('pending', 'approved')
     and coalesce(e.source_key, '') not like 'rent-%' and e.id is distinct from _skip $$;

create or replace function private.expense_same_receipt(_expense uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('id', x.id, 'label', x.label, 'spent_on', x.spent_on, 'status', x.status)), '[]'::jsonb)
    from public.evidence a
    join storage.objects ao on ao.bucket_id = 'expense-evidence' and ao.name = a.storage_path
    join storage.objects bo on bo.bucket_id = 'expense-evidence' and bo.name <> ao.name and bo.metadata->>'eTag' = ao.metadata->>'eTag'
    join public.evidence b on b.storage_path = bo.name
    join public.expenses x on x.id = b.expense_id and x.id <> _expense and x.status in ('pending', 'approved')
   where a.expense_id = _expense $$;
revoke all on function private.expense_matches(bigint, date, uuid), private.expense_same_receipt(uuid) from public, anon, authenticated;

create or replace function public.expense_duplicate_check(_amount bigint, _spent_on date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.inv_staff() or private.is_super_admin()) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return private.expense_matches(_amount, _spent_on);
end $$;

create or replace function public.expense_duplicate_flags(_ids uuid[]) returns table(id uuid, same_amount jsonb, same_receipt jsonb) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return query select e.id, private.expense_matches(e.amount_kobo, e.spent_on, e.id), private.expense_same_receipt(e.id)
    from public.expenses e where e.id = any(_ids) and e.status in ('pending', 'approved') and coalesce(e.source_key, '') not like 'rent-%';
end $$;

do $d$
declare _src text; _new text;
begin
  _src := pg_get_functiondef('public.submit_expense(text,bigint,uuid,date,uuid,text,jsonb)'::regprocedure);
  _new := replace(_src, '_evidence jsonb)', '_evidence jsonb, _not_duplicate text DEFAULT NULL::text)');
  _new := replace(_new, 'insert into public.expenses (category_id,', 'if jsonb_array_length(private.expense_matches(_amount_kobo, _spent_on)) > 0 and length(trim(coalesce(_not_duplicate, ''''))) < 5 then
    raise exception ''possible_duplicate'' using errcode = ''P0001''; end if;

  insert into public.expenses (duplicate_note, category_id,');
  _new := replace(_new, 'values (_category_id,', 'values (nullif(left(trim(coalesce(_not_duplicate, '''')), 200), ''''), _category_id,');
  _new := replace(_new, 'perform private.attach_evidence(_id, null, _evidence);', 'perform private.attach_evidence(_id, null, _evidence);
  if jsonb_array_length(private.expense_same_receipt(_id)) > 0 and length(trim(coalesce(_not_duplicate, ''''))) < 5 then
    raise exception ''receipt_already_used'' using errcode = ''P0001''; end if;');
  if position('_not_duplicate text' in _new) = 0 or position('possible_duplicate' in _new) = 0 or position('duplicate_note, category_id' in _new) = 0 or position('values (nullif' in _new) = 0 or position('receipt_already_used' in _new) = 0 then raise exception 'patch failed submit'; end if;
  drop function public.submit_expense(text,bigint,uuid,date,uuid,text,jsonb);
  execute _new;

  _src := pg_get_functiondef('public.inv_add_batch(uuid,text,bigint,date,uuid)'::regprocedure);
  _new := replace(_src, '_money_point uuid)', '_money_point uuid, _not_duplicate text DEFAULT NULL::text)');
  _new := replace(_new, 'select id into _cat from', 'if jsonb_array_length(private.expense_matches(_cost_kobo, _bought_on)) > 0 and length(trim(coalesce(_not_duplicate, ''''))) < 5 then
    raise exception ''possible_duplicate'' using errcode = ''P0001''; end if;
  select id into _cat from');
  _new := replace(_new, 'insert into public.expenses (category_id,', 'insert into public.expenses (duplicate_note, category_id,');
  _new := replace(_new, 'values (_cat,', 'values (nullif(left(trim(coalesce(_not_duplicate, '''')), 200), ''''), _cat,');
  if position('_not_duplicate text' in _new) = 0 or position('possible_duplicate' in _new) = 0 or position('duplicate_note, category_id' in _new) = 0 or position('values (nullif' in _new) = 0 then raise exception 'patch failed inv'; end if;
  drop function public.inv_add_batch(uuid,text,bigint,date,uuid);
  execute _new;
end $d$;

create or replace function public.public_price_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'promo', private.promo_active(),
    'packaging_kobo', coalesce((select (value->>'packaging_kobo')::bigint from public.settings where key = 'extras'), 0),
    'stain', (select value->'stain' from public.settings where key = 'extras'),
    'phone', (select value->>'phone' from public.settings where key = 'contact'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'price_kobo', i.price_kobo,
        'normal_kobo', i.normal_price_kobo, 'units', i.units, 'popular', coalesce(pop.rank, 999)) order by c.sort_order, c.name, i.sort_order, i.name)
      from public.items i left join public.item_categories c on c.id = i.category_id
      left join (select oi.item_id, row_number() over (order by sum(oi.qty) desc) as rank
                   from public.order_items oi join public.orders o on o.id = oi.order_id
                  where oi.removed_at is null and oi.item_id is not null and o.status <> 'cancelled' and o.created_at > now() - interval '120 days'
                  group by oi.item_id) pop on pop.item_id = i.id
      where i.active and i.price_kobo > 0), '[]'::jsonb)) $$;

revoke all on function public.expense_duplicate_check(bigint, date), public.expense_duplicate_flags(uuid[]) from public, anon;
grant execute on function public.expense_duplicate_check(bigint, date), public.expense_duplicate_flags(uuid[]) to authenticated;
revoke all on function public.submit_expense(text,bigint,uuid,date,uuid,text,jsonb,text), public.inv_add_batch(uuid,text,bigint,date,uuid,text) from public, anon;
grant execute on function public.submit_expense(text,bigint,uuid,date,uuid,text,jsonb,text), public.inv_add_batch(uuid,text,bigint,date,uuid,text) to authenticated;
revoke all on function public.public_price_list() from public;
grant execute on function public.public_price_list() to anon, authenticated;
