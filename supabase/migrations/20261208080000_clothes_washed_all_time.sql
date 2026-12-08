-- Clothes washed: add an "all time" view (one bar per month since the first order arrived).
create or replace function private.clothes_washed_series(_bucket text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare _today date := (now() at time zone 'Africa/Lagos')::date; _step interval; _n int; _first date; _out jsonb;
begin
  if _bucket = 'day' then
    _step := interval '1 day'; _n := 14; _first := _today - 13;
  elsif _bucket = 'week' then
    _step := interval '1 week'; _n := 12; _first := date_trunc('week', _today)::date - 77;
  elsif _bucket = 'month' then
    _step := interval '1 month'; _n := 12; _first := (date_trunc('month', _today) - interval '11 months')::date;
  elsif _bucket = 'all' then
    _step := interval '1 month';
    _first := date_trunc('month', coalesce((select min(arrived_on) from private.washed_orders(date '2000-01-01', _today)), _today))::date;
    _n := (extract(year from age(date_trunc('month', _today), _first)) * 12 + extract(month from age(date_trunc('month', _today), _first)))::int + 1;
  else
    raise exception 'invalid_bucket' using errcode = 'P0001';
  end if;
  with buckets as (
    select g::date as b_start, (g + _step - interval '1 day')::date as b_end
      from generate_series(_first::timestamp, _first::timestamp + _step * (_n - 1), _step) g
  ), w as (select * from private.washed_orders(_first, _today))
  select jsonb_build_object(
    'bucket', _bucket,
    'series', coalesce(jsonb_agg(jsonb_build_object(
        'start', b.b_start, 'end', least(b.b_end, _today),
        'pieces', coalesce((select sum(w.pieces) from w where w.arrived_on between b.b_start and b.b_end), 0),
        'orders', (select count(*) from w where w.arrived_on between b.b_start and b.b_end)
      ) order by b.b_start), '[]'::jsonb))
    into _out
    from buckets b;
  return _out;
end $$;

revoke all on function private.clothes_washed_series(text) from public, anon, authenticated;
