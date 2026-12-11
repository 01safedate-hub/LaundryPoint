-- Clothes washed for any date range (owner, 11 Dec 2026): custom "from–to", "last month", with exact dates and detail.
create or replace function public.admin_clothes_washed_range(_from date, _to date) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare _days int; _step interval; _unit text; _out jsonb;
begin
  if not private.is_super_admin() or not private.is_active() then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if _from is null or _to is null or _from > _to then raise exception 'invalid_range' using errcode = 'P0001'; end if;
  _days := _to - _from + 1;
  if _days > 1100 then raise exception 'range_too_long' using errcode = 'P0001'; end if;
  if _days <= 62 then _step := interval '1 day'; _unit := 'day';
  elsif _days <= 371 then _step := interval '1 week'; _unit := 'week';
  else _step := interval '1 month'; _unit := 'month'; end if;
  with w as (select * from private.washed_orders(_from, _to)),
  b as (
    select g::date as s, least((g + _step - interval '1 day')::date, _to) as e
      from generate_series(case _unit when 'week' then date_trunc('week', _from)::timestamp when 'month' then date_trunc('month', _from)::timestamp else _from::timestamp end,
                           _to::timestamp, _step) g
  )
  select jsonb_build_object(
    'from', _from, 'to', _to, 'days', _days, 'unit', _unit,
    'pieces', coalesce((select sum(pieces) from w), 0),
    'orders', (select count(*) from w),
    'series', coalesce((select jsonb_agg(jsonb_build_object('start', greatest(b.s, _from), 'end', b.e,
        'pieces', coalesce((select sum(w.pieces) from w where w.arrived_on between greatest(b.s, _from) and b.e), 0),
        'orders', (select count(*) from w where w.arrived_on between greatest(b.s, _from) and b.e)) order by b.s) from b), '[]'::jsonb),
    'busiest_day', (select jsonb_build_object('day', arrived_on, 'pieces', sum(pieces)) from w group by arrived_on order by sum(pieces) desc, arrived_on desc limit 1),
    'by_source', coalesce((select jsonb_object_agg(src, jsonb_build_object('pieces', p, 'orders', n)) from (
        select case when o.source = 'walk_in' and o.quick_order then 'quick_order' else o.source::text end as src, sum(w.pieces) p, count(*) n
          from w join public.orders o on o.id = w.order_id group by 1) x), '{}'::jsonb),
    'top_items', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'pieces', q) order by q desc) from (
        select coalesce(i.name, oi.name, 'Other') as name, sum(oi.qty) q
          from w join public.order_items oi on oi.order_id = w.order_id and oi.removed_at is null left join public.items i on i.id = oi.item_id
         group by 1 order by 2 desc limit 10) t), '[]'::jsonb)
  ) into _out;
  return _out;
end $$;
revoke all on function public.admin_clothes_washed_range(date, date) from public, anon;
grant execute on function public.admin_clothes_washed_range(date, date) to authenticated;
