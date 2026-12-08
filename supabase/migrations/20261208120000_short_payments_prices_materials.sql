-- Owner requests, 8 Dec 2026:
-- 1. Short payments: when a client refuses to pay in full, the desk records what was actually paid, picks a reason and
--    explains. The order is settled; the difference is written down (orders.shortfall_kobo + order_short_payments) and admin
--    is emailed. Partner pay counts only what the client actually paid.
-- 2. Partners get a price list (popular items + full list) and an email when prices change (one email per batch of changes).
-- 3. Partners can collect LaundryPoint materials after reaching their target twice.

-- 1. Short payments ---------------------------------------------------------------------------------------------------
alter table public.orders add column if not exists shortfall_kobo bigint not null default 0 check (shortfall_kobo >= 0);

create or replace function private.bill_total(_order uuid) returns bigint language sql stable security definer set search_path = ''
as $$ select greatest(0, o.items_total_kobo - o.discount_kobo - o.shortfall_kobo) + o.instant_fee_kobo from public.orders o where o.id = _order $$;

create table if not exists public.order_short_payments (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  due_kobo bigint not null check (due_kobo > 0),
  paid_kobo bigint not null check (paid_kobo >= 0),
  shortfall_kobo bigint not null check (shortfall_kobo > 0),
  reason text not null check (reason in ('refused_price', 'damaged_or_stained', 'missing_item', 'late', 'agreed_discount', 'other')),
  note text not null check (length(note) between 5 and 500),
  flagged_by uuid references public.profiles(id) on delete set null,
  flagged_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 300)
);
create index if not exists order_short_payments_order_idx on public.order_short_payments (order_id);
alter table public.order_short_payments enable row level security;
revoke all on table public.order_short_payments from anon, authenticated;
drop trigger if exists order_short_payments_audit on public.order_short_payments;
create trigger order_short_payments_audit after insert or update or delete on public.order_short_payments for each row execute function private.audit_row();

create or replace function public.desk_record_short_payment(_order uuid, _paid_kobo bigint, _mode text, _money_point uuid, _reason text, _note text, _ref_note text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _o public.orders; _due bigint; _short bigint; _ref text; _n text := trim(coalesce(_note, '')); _who text; _client text;
begin
  _o := private.walkin_order(_order, array['counted']::public.order_status[]);
  if _o.source = 'subscription' then raise exception 'not_for_subscription' using errcode = 'P0001'; end if;
  _due := private.items_due(_order);
  if _due <= 0 then raise exception 'nothing_to_pay' using errcode = 'P0001'; end if;
  if _paid_kobo is null or _paid_kobo < 0 or _paid_kobo >= _due then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  if _reason not in ('refused_price', 'damaged_or_stained', 'missing_item', 'late', 'agreed_discount', 'other') then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if length(_n) < 5 then raise exception 'note_required' using errcode = 'P0001'; end if;
  _short := _due - _paid_kobo;
  if _paid_kobo > 0 then
    if _mode not in ('cash', 'transfer', 'pos') then raise exception 'invalid_step' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.money_points where id = _money_point and active and kind <> 'online') then raise exception 'money_point_required' using errcode = 'P0001'; end if;
    if _mode <> 'cash' and length(trim(coalesce(_ref_note, ''))) < 3 then raise exception 'note_required' using errcode = 'P0001'; end if;
  end if;
  insert into public.order_short_payments (order_id, due_kobo, paid_kobo, shortfall_kobo, reason, note, flagged_by)
  values (_order, _due, _paid_kobo, _short, _reason, left(_n, 500), auth.uid());
  update public.orders set shortfall_kobo = shortfall_kobo + _short where id = _order;
  if _paid_kobo > 0 then
    _ref := 'WI-' || _o.order_no || '-' || encode(extensions.gen_random_bytes(4), 'hex');
    insert into public.payments (order_id, customer_id, purpose, kind, mode, amount_kobo, reference, status, money_point_id, note, recorded_by)
    values (_order, _o.customer_id, 'items', 'payment', _mode, _paid_kobo, _ref, 'success', _money_point,
            left('Short payment. ' || coalesce(nullif(trim(coalesce(_ref_note, '')), '') || '. ', '') || _n, 200), auth.uid());
  end if;
  update public.order_items set check_state = 'ok', check_note = 'Counted in front of the customer at the desk' where order_id = _order and removed_at is null;
  update public.orders set status = 'count_confirmed' where id = _order;
  select full_name into _who from public.profiles where id = auth.uid();
  select full_name into _client from public.profiles where id = _o.customer_id;
  perform private.xa_notify('notify_admin', 'Short payment on order #' || _o.order_no || ': ' || private.naira(_short) || ' not paid',
    jsonb_build_array(coalesce(_client, 'A client') || ' should have paid ' || private.naira(_due) || ' but paid ' || private.naira(_paid_kobo) || '.',
      'Reason: ' || replace(_reason, '_', ' ') || '. ' || _n,
      'Recorded by ' || coalesce(_who, 'staff') || '. Review it in Short payments.'),
    'short-' || _order || '-' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'paid_kobo', _paid_kobo, 'shortfall_kobo', _short, 'reference', _ref);
end $$;

create or replace function public.admin_short_payments() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_admin() and private.is_active()) then null else
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'order_id', s.order_id, 'order_no', o.order_no, 'client', c.full_name, 'phone', c.phone,
        'due_kobo', s.due_kobo, 'paid_kobo', s.paid_kobo, 'shortfall_kobo', s.shortfall_kobo, 'reason', s.reason, 'note', s.note,
        'flagged_by', f.full_name, 'flagged_at', s.flagged_at, 'reviewed_at', s.reviewed_at, 'reviewed_by', r.full_name, 'review_note', s.review_note)
        order by (s.reviewed_at is null) desc, s.flagged_at desc)
      from public.order_short_payments s join public.orders o on o.id = s.order_id left join public.profiles c on c.id = o.customer_id
      left join public.profiles f on f.id = s.flagged_by left join public.profiles r on r.id = s.reviewed_by), '[]'::jsonb) end
$$;

create or replace function public.admin_review_short_payment(_id bigint, _note text) returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  update public.order_short_payments set reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(left(trim(coalesce(_note, '')), 300), '')
   where id = _id and reviewed_at is null;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Partner pay counts only what the client actually paid.
create or replace function private.xa_paid_orders(_agent uuid, _from date, _to date)
 returns table(order_id uuid, order_no bigint, customer_id uuid, paid_on date, units integer, revenue_kobo bigint)
 language sql stable security definer set search_path to ''
as $function$
  select o.id, o.order_no, o.customer_id, x.paid_on,
         coalesce((select sum(oi.qty * coalesce(i.units, 1)) from public.order_items oi left join public.items i on i.id = oi.item_id
                    where oi.order_id = o.id and oi.removed_at is null), 0)::integer,
         greatest(0, o.items_total_kobo - o.discount_kobo - o.shortfall_kobo)
    from public.client_attributions a
    join public.orders o on o.customer_id = a.customer_id
                        and o.created_at >= a.set_at
                        and o.created_at < a.set_at + make_interval(months => coalesce((private.xa_cfg()->>'link_months')::int, 12))
    cross join lateral (select (max(p.paid_at) at time zone 'Africa/Lagos')::date as paid_on
                          from public.payments p where p.order_id = o.id and p.purpose = 'items' and p.kind = 'payment' and p.status = 'success') x
   where a.agent_id = _agent and o.status <> 'cancelled'
     and o.items_total_kobo > 0 and private.items_due(o.id) <= 0
     and x.paid_on between _from and _to
$function$;

-- 2. Price list and price-change emails --------------------------------------------------------------------------------
create or replace function public.price_list() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when auth.uid() is null or not (private.xa_is_agent(auth.uid(), true) or private.is_staff()) then null else jsonb_build_object(
    'promo', private.promo_active(),
    'updated_at', (select max(updated_at) from public.items where active),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'price_kobo', i.price_kobo,
        'normal_kobo', i.normal_price_kobo, 'units', i.units, 'popular', coalesce(pop.rank, 999)) order by c.name, i.name)
      from public.items i left join public.item_categories c on c.id = i.category_id
      left join (select oi.item_id, row_number() over (order by sum(oi.qty) desc) as rank
                   from public.order_items oi join public.orders o on o.id = oi.order_id
                  where oi.removed_at is null and o.status <> 'cancelled' and o.created_at > now() - interval '120 days'
                  group by oi.item_id) pop on pop.item_id = i.id
      where i.active and i.price_kobo > 0), '[]'::jsonb)) end
$$;
revoke all on function public.price_list() from public, anon;
grant execute on function public.price_list() to authenticated;

insert into public.settings (key, value) values ('price_change_notice', '{"pending_since": null, "last_sent": null}'::jsonb) on conflict (key) do nothing;

create or replace function private.mark_price_change() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.settings set value = jsonb_set(value, '{pending_since}', to_jsonb(now())) where key = 'price_change_notice';
  return null;
end $$;
revoke all on function private.mark_price_change() from public, anon, authenticated;

drop trigger if exists items_price_change_notice on public.items;
create trigger items_price_change_notice after update of price_kobo, active on public.items
  for each row when (old.price_kobo is distinct from new.price_kobo or old.active is distinct from new.active)
  execute function private.mark_price_change();

-- Sends one email to every approved partner, 15 minutes after the last price change of a batch.
create or replace function public.send_price_change_notice() returns integer language plpgsql security definer set search_path = ''
as $$
declare _v jsonb; _since timestamptz; _a record; _n int := 0; _key text;
begin
  select value into _v from public.settings where key = 'price_change_notice' for update;
  _since := nullif(_v->>'pending_since', '')::timestamptz;
  if _since is null or _since > now() - interval '15 minutes' then return 0; end if;
  _key := 'prices-' || extract(epoch from _since)::bigint;
  for _a in select a.user_id from public.external_agents a join public.profiles p on p.id = a.user_id where a.status = 'approved' and coalesce(p.status, 'active') = 'active' loop
    perform private.xa_email_agent(_a.user_id, 'Our prices have changed',
      jsonb_build_array('We have updated our laundry prices.',
        case when private.promo_active() then 'Our promo prices are on: most clothes are ₦400 and two-piece sets ₦800.' else 'Our promo has ended and normal prices are back.' end,
        'Open “Prices” on your partner page to see the new list and download the new price images for WhatsApp and printing.',
        'Please always quote clients our current prices.'),
      _key || '-' || _a.user_id, '/agent/prices');
    _n := _n + 1;
  end loop;
  update public.settings set value = jsonb_build_object('pending_since', null, 'last_sent', now()) where key = 'price_change_notice';
  return _n;
end $$;
revoke all on function public.send_price_change_notice() from public, anon, authenticated;
select cron.schedule('partner-price-change-notice', '*/10 * * * *', 'select public.send_price_change_notice()');

-- 3. Materials after reaching the target twice -------------------------------------------------------------------------
update public.settings set value = value || '{"materials_hits": 2}'::jsonb where key = 'external_agents' and not value ? 'materials_hits';
alter table public.external_agents add column if not exists materials_given_at timestamptz, add column if not exists materials_given_by uuid references public.profiles(id) on delete set null;

create or replace function private.xa_materials_unlock() returns trigger language plpgsql security definer set search_path = ''
as $$
declare _need int := coalesce((private.xa_cfg()->>'materials_hits')::int, 2); _hits int; _name text;
begin
  if not new.hit then return new; end if;
  select count(*) into _hits from public.external_agent_weeks where agent_id = new.agent_id and hit;
  if _hits = _need then
    select full_name into _name from public.profiles where id = new.agent_id;
    perform private.xa_email_agent(new.agent_id, 'Your LaundryPoint materials are ready to collect',
      jsonb_build_array('Well done! You have reached your target ' || _need || ' times.',
        'You can now come to our hub to collect your LaundryPoint materials. Bring your phone so we can see your partner page.'),
      'xa-materials-' || new.agent_id, '/agent/materials');
    perform private.xa_notify('notify_desk', 'Partner can collect materials: ' || coalesce(_name, 'partner'),
      jsonb_build_array(coalesce(_name, 'A partner') || ' has reached their target ' || _need || ' times and can collect LaundryPoint materials.',
        'When you give them, mark it in External agents.'), 'xa-materials-desk-' || new.agent_id);
  end if;
  return new;
end $$;
revoke all on function private.xa_materials_unlock() from public, anon, authenticated;
drop trigger if exists external_agent_weeks_materials on public.external_agent_weeks;
create trigger external_agent_weeks_materials after insert on public.external_agent_weeks for each row execute function private.xa_materials_unlock();

create or replace function public.xa_materials() returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('hits', (select count(*) from public.external_agent_weeks w where w.agent_id = a.user_id and w.hit),
    'needed', coalesce((private.xa_cfg()->>'materials_hits')::int, 2), 'given_at', a.materials_given_at)
    from public.external_agents a where a.user_id = auth.uid()
$$;

create or replace function public.admin_xa_materials_given(_agent uuid) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare _need int := coalesce((private.xa_cfg()->>'materials_hits')::int, 2);
begin
  if not (private.is_admin() or private.is_shift_manager()) or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if (select count(*) from public.external_agent_weeks where agent_id = _agent and hit) < _need then raise exception 'not_eligible' using errcode = 'P0001'; end if;
  update public.external_agents set materials_given_at = now(), materials_given_by = auth.uid(), updated_at = now() where user_id = _agent and materials_given_at is null;
  if not found then raise exception 'wrong_state' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.desk_record_short_payment(uuid, bigint, text, uuid, text, text, text), public.admin_short_payments(), public.admin_review_short_payment(bigint, text),
  public.xa_materials(), public.admin_xa_materials_given(uuid) from public, anon;
grant execute on function public.desk_record_short_payment(uuid, bigint, text, uuid, text, text, text), public.admin_short_payments(), public.admin_review_short_payment(bigint, text),
  public.xa_materials(), public.admin_xa_materials_given(uuid) to authenticated;

-- Admin view of partner media also shows targets reached and whether materials were given.
create or replace function public.admin_xa_media() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not (private.is_admin() and private.is_active()) then null else
    coalesce((select jsonb_object_agg(a.user_id, jsonb_build_object('photo_path', a.photo_path, 'photo_at', a.photo_at, 'poster_path', a.poster_path, 'poster_at', a.poster_at,
        'hits', (select count(*) from public.external_agent_weeks w where w.agent_id = a.user_id and w.hit),
        'materials_needed', coalesce((private.xa_cfg()->>'materials_hits')::int, 2), 'materials_given_at', a.materials_given_at))
                from public.external_agents a), '{}'::jsonb) end
$$;
