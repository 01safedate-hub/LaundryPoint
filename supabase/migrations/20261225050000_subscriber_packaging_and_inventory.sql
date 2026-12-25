-- Plan pickups pay packaging the same way as extra clothes (before washing). Controlled by settings extras.packaging_kobo.
alter table public.subscription_pickups add column if not exists packaging_kobo bigint not null default 0 check (packaging_kobo >= 0);
do $d$
declare _r record; _src text; _new text;
begin
  for _r in select * from (values
    ('private.finalize_subscription_pickup_count', 'status = ''collected''', 'status = ''collected'', packaging_kobo = coalesce((select (value->>''packaging_kobo'')::bigint from public.settings where key = ''extras''), 0)'),
    ('private.finalize_subscription_pickup_count', 'if _overage = 0 and _excluded_kobo = 0 then', 'if _overage = 0 and _excluded_kobo = 0 and (select packaging_kobo from public.subscription_pickups where id = _sp.id) = 0 then'),
    ('public.desk_record_payment', '_due := coalesce(_sp.overage_kobo, 0) + coalesce(_sp.excluded_kobo, 0);', '_due := coalesce(_sp.overage_kobo, 0) + coalesce(_sp.excluded_kobo, 0) + _sp.packaging_kobo;'),
    ('public.create_extra_clothes_payment_intent', '_amount := coalesce(_pickup_row.overage_kobo,0) + coalesce(_pickup_row.excluded_kobo,0);', '_amount := coalesce(_pickup_row.overage_kobo,0) + coalesce(_pickup_row.excluded_kobo,0) + _pickup_row.packaging_kobo;'),
    ('public.settle_online_payment', '(_pickup.overage_kobo>0 or _pickup.excluded_kobo>0)', '(_pickup.overage_kobo>0 or _pickup.excluded_kobo>0 or _pickup.packaging_kobo>0)')
  ) v(fn, a, b) loop
    _src := pg_get_functiondef(_r.fn::regproc::oid);
    _new := replace(_src, _r.a, _r.b);
    if _new = _src then raise exception 'patch failed: % / %', _r.fn, _r.a; end if;
    execute _new;
  end loop;
end $d$;

-- ---------------------------------------------------------------- inventory
create or replace function private.inv_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_active() and exists (select 1 from public.user_roles where user_id = auth.uid() and role::text in ('secretary', 'admin', 'super_admin')) $$;
grant execute on function private.inv_staff() to authenticated;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  item_group text not null check (length(item_group) between 2 and 60),
  name text not null check (length(name) between 2 and 80),
  description text,
  charged boolean not null default false,
  photos text[] not null default '{}',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (item_group, name)
);
create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id),
  quantity text,
  cost_kobo bigint not null check (cost_kobo > 0),
  bought_on date not null,
  expense_id uuid references public.expenses(id),
  added_by uuid references auth.users(id),
  added_at timestamptz not null default now(),
  finished_at timestamptz,
  finished_by uuid references auth.users(id),
  cancelled boolean not null default false
);
create unique index if not exists inventory_one_open_batch on public.inventory_batches(item_id) where finished_at is null;
alter table public.inventory_items enable row level security;
alter table public.inventory_batches enable row level security;
drop policy if exists "inventory staff read items" on public.inventory_items;
create policy "inventory staff read items" on public.inventory_items for select to authenticated using (private.is_staff());
drop policy if exists "inventory staff read batches" on public.inventory_batches;
create policy "inventory staff read batches" on public.inventory_batches for select to authenticated using (private.inv_staff());
revoke insert, update, delete on public.inventory_items, public.inventory_batches from anon, authenticated;

alter table public.order_stain_charges add column if not exists batch_id uuid references public.inventory_batches(id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inventory-photos', 'inventory-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
drop policy if exists "inventory photos read" on storage.objects;
create policy "inventory photos read" on storage.objects for select to authenticated using (bucket_id = 'inventory-photos' and private.inv_staff());
drop policy if exists "inventory photos add" on storage.objects;
create policy "inventory photos add" on storage.objects for insert to authenticated with check (bucket_id = 'inventory-photos' and private.inv_staff());

create or replace function public.inv_save_item(_id uuid, _group text, _name text, _description text, _charged boolean, _photos text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare _r uuid;
begin
  if not private.inv_staff() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if length(trim(coalesce(_group, ''))) < 2 or length(trim(coalesce(_name, ''))) < 2 then raise exception 'name_required' using errcode = 'P0001'; end if;
  if _id is null then
    insert into public.inventory_items (item_group, name, description, charged, photos, created_by)
    values (trim(_group), trim(_name), nullif(trim(coalesce(_description, '')), ''), coalesce(_charged, false), coalesce(_photos, '{}'), auth.uid()) returning id into _r;
  else
    update public.inventory_items set item_group = trim(_group), name = trim(_name), description = nullif(trim(coalesce(_description, '')), ''),
      charged = coalesce(_charged, false), photos = photos || coalesce(_photos, '{}') where id = _id returning id into _r;
  end if;
  return _r;
end $$;

-- A purchase is one expense. The super admin's counts at once; anyone else's waits for approval.
create or replace function public.inv_add_batch(_item uuid, _quantity text, _cost_kobo bigint, _bought_on date, _money_point uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _i public.inventory_items; _id uuid := gen_random_uuid(); _cat uuid; _exp uuid; _boss boolean;
begin
  if not private.inv_staff() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _i from public.inventory_items where id = _item;
  if not found then raise exception 'item_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from public.inventory_batches where item_id = _item and finished_at is null) then raise exception 'batch_still_open' using errcode = 'P0001'; end if;
  if _cost_kobo is null or _cost_kobo <= 0 then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  if _bought_on is null or _bought_on > private.today_lagos() then raise exception 'invalid_date' using errcode = 'P0001'; end if;
  _boss := exists (select 1 from public.user_roles where user_id = auth.uid() and role::text = 'super_admin');
  select id into _cat from public.expense_categories where name = 'Detergent and supplies';
  insert into public.expenses (category_id, label, amount_kobo, spent_on, money_point_id, entered_by, status, decided_by, decided_at, source_key)
  values (_cat, left('Inventory: ' || _i.name || coalesce(' (' || nullif(trim(coalesce(_quantity, '')), '') || ')', ''), 200), _cost_kobo, _bought_on, _money_point, auth.uid(),
          (case when _boss then 'approved' else 'pending' end), case when _boss then auth.uid() end, case when _boss then now() end, 'inventory-' || _id)
  returning id into _exp;
  insert into public.inventory_batches (id, item_id, quantity, cost_kobo, bought_on, expense_id, added_by)
  values (_id, _item, nullif(trim(coalesce(_quantity, '')), ''), _cost_kobo, _bought_on, _exp, auth.uid());
  return _id;
end $$;

create or replace function private.inv_stats(_batch uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'uses', count(s.id), 'free_uses', count(s.id) filter (where s.charged_kobo = 0),
    'money_kobo', coalesce(sum(s.charged_kobo) filter (where s.payment_id is not null or private.items_due(s.order_id) <= 0), 0),
    'unpaid_kobo', coalesce(sum(s.charged_kobo) filter (where s.payment_id is null and private.items_due(s.order_id) > 0), 0),
    'orders_washed', (select count(*) from public.orders o, public.inventory_batches b where b.id = _batch
        and o.ready_at >= (b.bought_on::timestamp at time zone 'Africa/Lagos') and o.ready_at <= coalesce(b.finished_at, now())))
    from public.inventory_batches x
    left join (select s.* from public.order_stain_charges s join public.orders o on o.id = s.order_id and o.status <> 'cancelled' where s.removed_at is null) s on s.batch_id = x.id
   where x.id = _batch $$;

create or replace function public.inventory_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.inv_staff() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'prices', (select value->'stain' from public.settings where key = 'extras'),
    'flagged_without_charge', (select count(distinct p.order_id) from public.order_photos p where p.kind = 'stain' and p.created_at >= '2026-12-25'
        and not exists (select 1 from public.order_stain_charges s where s.order_id = p.order_id and s.removed_at is null)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'group', i.item_group, 'name', i.name, 'description', i.description, 'charged', i.charged, 'photos', i.photos,
        'batches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'quantity', b.quantity, 'cost_kobo', b.cost_kobo, 'bought_on', b.bought_on,
              'finished_at', b.finished_at, 'expense_status', e.status) || private.inv_stats(b.id) order by b.added_at desc)
            from public.inventory_batches b left join public.expenses e on e.id = b.expense_id where b.item_id = i.id and not b.cancelled), '[]'::jsonb))
        order by i.item_group, i.name) from public.inventory_items i), '[]'::jsonb));
end $$;

create or replace function public.inv_finish_batch(_batch uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.inv_staff() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.inventory_batches set finished_at = now(), finished_by = auth.uid() where id = _batch and finished_at is null;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
end $$;

-- Undo a purchase typed by mistake: only before it has been used.
create or replace function public.inv_cancel_batch(_batch uuid) returns void language plpgsql security definer set search_path = '' as $$
declare _b public.inventory_batches;
begin
  perform private.require_super_admin();
  select * into _b from public.inventory_batches where id = _batch and finished_at is null for update;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  if exists (select 1 from public.order_stain_charges where batch_id = _batch and removed_at is null) then raise exception 'batch_used' using errcode = 'P0001'; end if;
  update public.inventory_batches set finished_at = now(), finished_by = auth.uid(), cancelled = true where id = _batch;
  update public.expenses set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = 'Inventory purchase cancelled' where id = _b.expense_id and status in ('pending', 'approved');
end $$;

create or replace function public.set_stain_prices(_single bigint, _multiple bigint, _extreme bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  if _single is null or _single <= 0 or _multiple < _single or _extreme < _multiple or _extreme > 10000000 then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  update public.settings set value = jsonb_set(value, '{stain}', jsonb_build_object('single', _single, 'multiple', _multiple, 'extreme', _extreme)) where key = 'extras';
end $$;

-- Stain charges now name the stain remover used.
do $d$
declare _src text; _new text;
begin
  _src := pg_get_functiondef('public.add_stain_charge(uuid,uuid,text,bigint,text,text,uuid,text)'::regprocedure);
  _new := replace(_src, '_ref_note text DEFAULT NULL::text)', '_ref_note text DEFAULT NULL::text, _chemical uuid DEFAULT NULL::uuid)');
  _new := replace(_new, '_id uuid;', '_id uuid; _batch uuid;');
  _new := replace(_new, 'insert into public.order_stain_charges (order_id, order_item_id, item_name, level, standard_kobo, charged_kobo, reason, created_by)',
    'if _chemical is not null then
    select b.id into _batch from public.inventory_batches b join public.inventory_items i on i.id = b.item_id where b.item_id = _chemical and i.charged and b.finished_at is null;
    if _batch is null then raise exception ''chemical_not_in_stock'' using errcode = ''P0001''; end if;
  elsif exists (select 1 from public.inventory_batches b join public.inventory_items i on i.id = b.item_id where i.charged and b.finished_at is null) then
    raise exception ''chemical_required'' using errcode = ''P0001'';
  end if;
  insert into public.order_stain_charges (batch_id, order_id, order_item_id, item_name, level, standard_kobo, charged_kobo, reason, created_by)');
  _new := replace(_new, 'values (_order, _item, _i.name,', 'values (_batch, _order, _item, _i.name,');
  if position('_chemical uuid' in _new) = 0 or position('chemical_required' in _new) = 0 or position('values (_batch' in _new) = 0 then raise exception 'patch failed'; end if;
  drop function public.add_stain_charge(uuid,uuid,text,bigint,text,text,uuid,text);
  execute _new;
end $d$;

revoke all on function private.inv_stats(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['public.add_stain_charge(uuid,uuid,text,bigint,text,text,uuid,text,uuid)', 'public.inv_save_item(uuid,text,text,text,boolean,text[])',
    'public.inv_add_batch(uuid,text,bigint,date,uuid)', 'public.inventory_overview()', 'public.inv_finish_batch(uuid)', 'public.inv_cancel_batch(uuid)', 'public.set_stain_prices(bigint,bigint,bigint)']
  loop execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f); end loop;
end $$;

-- Chemicals in stock that can be chosen on a stain charge (cashiers cannot read purchases directly).
create or replace function public.stain_chemicals() returns table(id uuid, name text) language sql stable security definer set search_path = '' as $$
  select i.id, i.name from public.inventory_items i join public.inventory_batches b on b.item_id = i.id and b.finished_at is null
   where i.charged and private.is_money_staff() and private.is_active() order by i.name $$;
revoke all on function public.stain_chemicals() from public, anon;
grant execute on function public.stain_chemicals() to authenticated;
