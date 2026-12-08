-- Promo prices with an on/off switch, and item units for agent targets.
--
-- items.price_kobo stays the ONE price every existing screen, order and function reads. Two new columns hold
-- the two price lists: normal_price_kobo (always set) and promo_price_kobo (set only for items on promo).
-- The switch rewrites price_kobo from those columns. Orders already counted keep the prices they were counted at.
-- Editing an item on the normal Price list page keeps working: the change is saved into whichever list is in use.

alter table public.items add column if not exists normal_price_kobo bigint;
alter table public.items add column if not exists promo_price_kobo bigint;
alter table public.items add column if not exists units smallint not null default 1;

-- Normal price = the price before the 29 November promo (saved at the time); promo price = today's price for the
-- 64 items the promo changed.
update public.items i set normal_price_kobo = coalesce(b.price_kobo, i.price_kobo),
                          promo_price_kobo = case when b.price_kobo is not null and b.price_kobo <> i.price_kobo then i.price_kobo end
  from (select it.id, bk.price_kobo from public.items it left join private.item_prices_before_promo_20261129 bk on bk.id = it.id) b
 where b.id = i.id and i.normal_price_kobo is null;

alter table public.items alter column normal_price_kobo set not null;
alter table public.items add constraint items_normal_price_nonnegative check (normal_price_kobo >= 0);
alter table public.items add constraint items_promo_price_valid check (promo_price_kobo is null or (promo_price_kobo > 0 and promo_price_kobo <= normal_price_kobo));
alter table public.items add constraint items_units_range check (units between 1 and 5);

-- Big items count as 2 units towards agent targets (owner's list, 8 Dec 2026). Editable per item afterwards.
update public.items i set units = 2
  from public.item_categories c
 where c.id = i.category_id
   and (c.name in ('Heavy bedding and rugs', 'Curtains', 'Heavy coats')
        or i.name in ('Suit, 2 piece', 'Suit, 3 piece', 'Tuxedo', 'Agbada', 'Two-piece Ankara', 'Buba and sokoto',
                      'Iro and buba', 'Senator set', 'Tracksuit set', 'School uniform set'));

insert into public.settings (key, value) values ('promo', jsonb_build_object('active', true, 'changed_at', now(), 'changed_by', null))
on conflict (key) do nothing;

create or replace function private.promo_active()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select (value->>'active')::boolean from public.settings where key = 'promo'), false) $$;

-- Keeps price_kobo, normal_price_kobo and promo_price_kobo in step, whoever edits the item.
create or replace function private.items_price_sync()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare _promo boolean := private.promo_active();
begin
  if coalesce(current_setting('lp.promo_sync', true), '') = '1' then return new; end if;   -- the switch itself
  if tg_op = 'INSERT' then
    new.normal_price_kobo := coalesce(new.normal_price_kobo, new.price_kobo);
    new.price_kobo := case when _promo and new.promo_price_kobo is not null then new.promo_price_kobo else new.normal_price_kobo end;
    return new;
  end if;
  if new.normal_price_kobo is distinct from old.normal_price_kobo or new.promo_price_kobo is distinct from old.promo_price_kobo then
    -- Prices set on the Promo page: the price in use follows them.
    new.price_kobo := case when _promo and new.promo_price_kobo is not null then new.promo_price_kobo else new.normal_price_kobo end;
  elsif new.price_kobo is distinct from old.price_kobo then
    -- A price typed on the Price list page: save it into the list that is in use right now.
    if _promo and old.promo_price_kobo is not null then
      if new.price_kobo > new.normal_price_kobo then new.normal_price_kobo := new.price_kobo; end if;   -- never a "promo" above normal
      new.promo_price_kobo := new.price_kobo;
    else
      new.normal_price_kobo := new.price_kobo;
      if new.promo_price_kobo is not null and new.promo_price_kobo > new.normal_price_kobo then new.promo_price_kobo := new.normal_price_kobo; end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists items_price_sync on public.items;
create trigger items_price_sync before insert or update on public.items
  for each row execute function private.items_price_sync();

-- The switch. Admin and super admin. Returns how many items changed price.
create or replace function public.admin_set_promo(_active boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _n int;
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _active is null then raise exception 'invalid_step' using errcode = 'P0001'; end if;
  insert into public.settings (key, value) values ('promo', jsonb_build_object('active', _active, 'changed_at', now(), 'changed_by', auth.uid()))
  on conflict (key) do update set value = excluded.value;
  perform set_config('lp.promo_sync', '1', true);
  update public.items
     set price_kobo = case when _active and promo_price_kobo is not null then promo_price_kobo else normal_price_kobo end,
         updated_at = now()
   where price_kobo is distinct from (case when _active and promo_price_kobo is not null then promo_price_kobo else normal_price_kobo end);
  get diagnostics _n = row_count;
  perform set_config('lp.promo_sync', '', true);
  return jsonb_build_object('active', _active, 'items_changed', _n,
    'items_on_promo', (select count(*) from public.items where promo_price_kobo is not null and active));
end $$;

-- Set one item's normal price, promo price (null = not on promo) and units. Admin and super admin.
create or replace function public.admin_set_item_prices(_item uuid, _normal_kobo bigint, _promo_kobo bigint, _units integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _i public.items;
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _normal_kobo is null or _normal_kobo < 0 or _normal_kobo > 100000000 then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  if _promo_kobo is not null and (_promo_kobo <= 0 or _promo_kobo > _normal_kobo) then raise exception 'promo_above_normal' using errcode = 'P0001'; end if;
  if _units is null or _units < 1 or _units > 5 then raise exception 'invalid_units' using errcode = 'P0001'; end if;
  update public.items set normal_price_kobo = _normal_kobo, promo_price_kobo = _promo_kobo, units = _units, updated_at = now()
   where id = _item returning * into _i;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', _i.id, 'price_kobo', _i.price_kobo, 'normal_price_kobo', _i.normal_price_kobo, 'promo_price_kobo', _i.promo_price_kobo, 'units', _i.units);
end $$;

revoke all on function private.promo_active() from public, anon, authenticated;
revoke all on function private.items_price_sync() from public, anon, authenticated;
revoke all on function public.admin_set_promo(boolean) from public, anon;
revoke all on function public.admin_set_item_prices(uuid, bigint, bigint, integer) from public, anon;
grant execute on function public.admin_set_promo(boolean) to authenticated;
grant execute on function public.admin_set_item_prices(uuid, bigint, bigint, integer) to authenticated;
