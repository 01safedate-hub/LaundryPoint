-- Owner, 24 Dec 2026: ₦200 packaging on every new order, and stain removal charged per clothing item
-- (single spot ₦200, multiple spots ₦500, extreme ₦1,500). Both are company money; agents earn nothing on them.
-- A short payment comes off the clothes money first. Existing orders are unchanged.
-- Plan (subscription) orders get no automatic packaging yet: they have no items bill to add it to.
insert into public.settings (key, value) values ('extras', jsonb_build_object('packaging_kobo', 0,
  'stain', jsonb_build_object('single', 20000, 'multiple', 50000, 'extreme', 150000)))
on conflict (key) do nothing;

alter table public.orders add column if not exists packaging_kobo bigint not null default 0 check (packaging_kobo >= 0);
alter table public.orders add column if not exists stain_kobo bigint not null default 0 check (stain_kobo >= 0);
alter table public.orders add column if not exists extras_kobo bigint
  generated always as ((case when items_total_kobo > 0 then packaging_kobo else 0 end) + stain_kobo) stored;

create or replace function private.set_packaging() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.packaging_kobo := case when new.source::text = 'subscription' or new.parent_order_id is not null then 0
    else coalesce((select (value->>'packaging_kobo')::bigint from public.settings where key = 'extras'), 0) end;
  new.stain_kobo := 0;
  return new;
end $$;
drop trigger if exists orders_packaging on public.orders;
create trigger orders_packaging before insert on public.orders for each row execute function private.set_packaging();

create table if not exists public.order_stain_charges (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  item_name text not null,
  level text not null check (level in ('single', 'multiple', 'extreme')),
  standard_kobo bigint not null,
  charged_kobo bigint not null check (charged_kobo >= 0),
  reason text,
  payment_id uuid references public.payments(id) on delete set null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users(id)
);
create index if not exists order_stain_charges_order on public.order_stain_charges(order_id) where removed_at is null;
alter table public.order_stain_charges enable row level security;
drop policy if exists "staff and owner read stain charges" on public.order_stain_charges;
create policy "staff and owner read stain charges" on public.order_stain_charges for select to authenticated
  using (private.is_staff() or exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid())));
revoke insert, update, delete on public.order_stain_charges from anon, authenticated;

create or replace function private.stain_total() returns trigger language plpgsql security definer set search_path = '' as $$
declare _o uuid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
begin
  update public.orders set stain_kobo = coalesce((select sum(charged_kobo) from public.order_stain_charges where order_id = _o and removed_at is null), 0) where id = _o;
  return null;
end $$;
drop trigger if exists stain_total on public.order_stain_charges;
create trigger stain_total after insert or update or delete on public.order_stain_charges for each row execute function private.stain_total();

-- An unpaid stain charge goes when its clothing line is taken off the list.
create or replace function private.stain_follow_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.order_stain_charges set removed_at = now() where order_item_id = new.id and removed_at is null and payment_id is null;
  return null;
end $$;
drop trigger if exists order_items_stain_follow on public.order_items;
create trigger order_items_stain_follow after update of removed_at on public.order_items for each row
  when (new.removed_at is not null) execute function private.stain_follow_item();

create or replace function private.bill_total(_order uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0, o.items_total_kobo - o.discount_kobo + o.extras_kobo - o.shortfall_kobo) + o.instant_fee_kobo from public.orders o where o.id = _order $$;

create or replace function private.ia_order_value(_order uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select case when o.status = 'cancelled' then 0 else greatest(0, private.items_paid(o.id) - coalesce(o.instant_fee_kobo, 0) - o.extras_kobo) end
    from public.orders o where o.id = _order $$;

create or replace function private.extra_lines(_order uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'qty', 1, 'unit_kobo', x.kobo, 'line_kobo', x.kobo)), '[]'::jsonb) from (
    select 'Packaging' as name, o.packaging_kobo as kobo from public.orders o where o.id = _order and o.packaging_kobo > 0 and o.items_total_kobo > 0
    union all
    select 'Stain removal: ' || s.item_name, s.charged_kobo from public.order_stain_charges s where s.order_id = _order and s.removed_at is null and s.charged_kobo > 0) x $$;

-- Patch the places that worked out the bill themselves.
do $d$
declare _r record; _src text; _new text;
begin
  for _r in select * from (values
    ('public.create_payment_intent(uuid,text,text)', '(greatest(0, _o.items_total_kobo - _o.discount_kobo) + _o.instant_fee_kobo) - _paid', 'private.bill_total(_o.id) - _paid'),
    ('public.settle_online_payment(text,text,bigint)', 'greatest(0,_o.items_total_kobo-_o.discount_kobo)+_o.instant_fee_kobo', 'private.bill_total(_o.id)'),
    ('public.verify_order_code(uuid,text,text)', '(greatest(0, _o.items_total_kobo - _o.discount_kobo) + _o.instant_fee_kobo)', 'private.bill_total(_o.id)'),
    ('public.desk_walkin_recent', 'greatest(0, o.items_total_kobo - o.discount_kobo) + o.instant_fee_kobo', 'private.bill_total(o.id)'),
    ('public.refresh_order_commission(uuid)', '_eligible_due := greatest(', '_paid_total := greatest(0, _paid_total - _o.extras_kobo);
  _eligible_due := greatest('),
    ('private.cc_paid_items(date,date)', 'o.items_total_kobo - o.discount_kobo - o.shortfall_kobo', 'o.items_total_kobo - o.discount_kobo + o.extras_kobo - o.shortfall_kobo'),
    ('private.cc_paid_items(date,date)', 'and p.status = ''success'') paid_on', 'and p.status = ''success'' and not exists (select 1 from public.order_stain_charges s where s.payment_id = p.id)) paid_on'),
    ('private.xa_paid_orders(uuid,date,date)', 'and p.status = ''success'') x', 'and p.status = ''success'' and not exists (select 1 from public.order_stain_charges s where s.payment_id = p.id)) x'),
    ('private.enqueue_items_receipt(uuid,text)', 'insert into public.email_outbox', '_lines := _lines || private.extra_lines(_order);
  insert into public.email_outbox'),
    ('private.queue_count_summary(uuid)', 'insert into public.email_outbox', 'if _prices then
    select _items || coalesce(jsonb_agg(l), ''[]''::jsonb), _sum + coalesce(sum((l->>''line_kobo'')::bigint), 0) into _items, _sum
      from public.orders o cross join lateral jsonb_array_elements(private.extra_lines(o.id)) l where o.id = _root.id or o.parent_order_id = _root.id;
  end if;
  insert into public.email_outbox')
  ) v(fn, a, b) loop
    _src := pg_get_functiondef(case when position('(' in _r.fn) > 0 then _r.fn::regprocedure::oid else _r.fn::regproc::oid end);
    _new := replace(_src, _r.a, _r.b);
    if _new = _src then raise exception 'patch failed: % / %', _r.fn, _r.a; end if;
    execute _new;
  end loop;
end $d$;

create or replace function public.add_stain_charge(_order uuid, _item uuid, _level text, _charged_kobo bigint, _reason text default null,
  _mode text default null, _money_point uuid default null, _ref_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _o public.orders; _i public.order_items; _std bigint; _why text := nullif(trim(coalesce(_reason, '')), ''); _pay_now boolean; _pay uuid; _ref text; _id uuid;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _o from public.orders where id = _order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0001'; end if;
  if _o.status::text in ('cancelled', 'delivered', 'closed') then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  select * into _i from public.order_items where id = _item and order_id = _order and removed_at is null;
  if not found then raise exception 'item_not_found' using errcode = 'P0001'; end if;
  select (value->'stain'->>_level)::bigint into _std from public.settings where key = 'extras';
  if _std is null then raise exception 'invalid_step' using errcode = 'P0001'; end if;
  if _charged_kobo is null or _charged_kobo < 0 or _charged_kobo > _std then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  if _charged_kobo < _std and (_why is null or length(_why) < 5) then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if (select count(*) from public.order_stain_charges where order_item_id = _item and removed_at is null) >= _i.qty then raise exception 'stain_already_added' using errcode = 'P0001'; end if;
  -- Still on an open bill: add it there. Otherwise the money has to be taken now.
  _pay_now := _o.source::text = 'subscription' or not (_o.status::text in ('agent_arrived', 'counted') or (_o.pay_later_at is not null and _o.paid_confirmed_at is null));
  if _pay_now and _charged_kobo > 0 then
    if _mode is null or _mode not in ('cash', 'transfer', 'pos') then raise exception 'payment_needed_now' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.money_points where id = _money_point and active and kind <> 'online') then raise exception 'money_point_required' using errcode = 'P0001'; end if;
    if _mode <> 'cash' and length(trim(coalesce(_ref_note, ''))) < 3 then raise exception 'note_required' using errcode = 'P0001'; end if;
  end if;
  insert into public.order_stain_charges (order_id, order_item_id, item_name, level, standard_kobo, charged_kobo, reason, created_by)
  values (_order, _item, _i.name, _level, _std, _charged_kobo, left(_why, 200), auth.uid()) returning id into _id;
  if _pay_now and _charged_kobo > 0 then
    _ref := 'ST-' || _o.order_no || '-' || encode(extensions.gen_random_bytes(4), 'hex');
    insert into public.payments (order_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by, paid_at)
    values (_order, _o.customer_id, 'items', 'payment', _mode, _charged_kobo, _ref, 'success', _money_point,
            left('Stain removal: ' || _i.name || coalesce(' · ' || nullif(trim(coalesce(_ref_note, '')), ''), ''), 200), auth.uid(), now())
    returning id into _pay;
    update public.order_stain_charges set payment_id = _pay where id = _id;
  end if;
  insert into public.order_events (order_id, actor_id, event, detail)
  values (_order, auth.uid(), 'stain_charge', jsonb_build_object('item', _i.name, 'level', _level, 'charged_kobo', _charged_kobo, 'standard_kobo', _std, 'paid_now', _pay_now));
  return jsonb_build_object('paid_now', _pay_now);
end $$;

create or replace function public.remove_stain_charge(_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare _s public.order_stain_charges; _o public.orders;
begin
  if not private.is_money_staff() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select * into _s from public.order_stain_charges where id = _id and removed_at is null;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  select * into _o from public.orders where id = _s.order_id for update;
  if _s.payment_id is not null or (_s.charged_kobo > 0 and private.items_paid(_o.id) > private.bill_total(_o.id) - _s.charged_kobo) then
    raise exception 'already_paid' using errcode = 'P0001';
  end if;
  update public.order_stain_charges set removed_at = now(), removed_by = auth.uid() where id = _id;
end $$;

revoke all on function private.set_packaging(), private.stain_total(), private.stain_follow_item(), private.extra_lines(uuid) from public, anon, authenticated;
revoke all on function public.add_stain_charge(uuid, uuid, text, bigint, text, text, uuid, text), public.remove_stain_charge(uuid) from public, anon;
grant execute on function public.add_stain_charge(uuid, uuid, text, bigint, text, text, uuid, text), public.remove_stain_charge(uuid) to authenticated;
