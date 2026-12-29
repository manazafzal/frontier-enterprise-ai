-- Phase 6 candidate only. Shared application budget, not a provider account quota.
-- Apply to a disposable PostgreSQL database for tests; hosted DB untouched.
begin;
create role chronicle_budget_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role chronicle_budget_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema chronicle_budget_private authorization chronicle_budget_owner;
revoke all on schema chronicle_budget_private from public;
grant usage on schema chronicle_budget_private to chronicle_budget_runtime;

create table chronicle_budget_private.daily_usage (
  utc_day date primary key,
  used integer not null check (used between 0 and 10000)
);
alter table chronicle_budget_private.daily_usage owner to chronicle_budget_owner;
alter table chronicle_budget_private.daily_usage enable row level security;
alter table chronicle_budget_private.daily_usage force row level security;
create policy chronicle_budget_owner_read on chronicle_budget_private.daily_usage
  for select to chronicle_budget_owner using (true);
create policy chronicle_budget_owner_insert on chronicle_budget_private.daily_usage
  for insert to chronicle_budget_owner with check (true);
create policy chronicle_budget_owner_update on chronicle_budget_private.daily_usage
  for update to chronicle_budget_owner using (true) with check (true);
revoke all on table chronicle_budget_private.daily_usage from public, chronicle_budget_runtime;

-- One global row per UTC day. Guarded upsert is atomic across independent workers.
-- No per-role/tenant allocation, mutable limit input, decrement, refund or direct table grant.
create function chronicle_budget_private.reserve_neurons(p_day date,p_neurons integer)
returns table(accepted boolean,day text,used integer)
language plpgsql security definer set search_path=pg_catalog as $$
declare
  utc_now timestamp := clock_timestamp() at time zone 'UTC';
  current_day date := utc_now::date;
  spent integer;
begin
  if p_day is distinct from current_day
    or p_neurons is null or p_neurons < 1 or p_neurons > 10000
    or utc_now::time >= time '23:55:00' then
    return query select false, current_day::text, null::integer;
    return;
  end if;
  insert into chronicle_budget_private.daily_usage as d(utc_day,used)
    values (current_day,p_neurons)
  on conflict (utc_day) do update set used = d.used + excluded.used
    where d.used + excluded.used <= 10000
    and (clock_timestamp() at time zone 'UTC')::date = current_day
    and (clock_timestamp() at time zone 'UTC')::time < time '23:55:00'
  returning d.used into spent;
  if spent is null then
    select d.used into spent from chronicle_budget_private.daily_usage d where d.utc_day=current_day;
    return query select false, current_day::text, spent;
  else
    -- Recheck UTC time after acquiring the unique row lock. Burn any accepted
    -- reservation crossing the cutoff; do not release it for retry.
    if (clock_timestamp() at time zone 'UTC')::date <> current_day
      or (clock_timestamp() at time zone 'UTC')::time >= time '23:55:00' then
      return query select false, current_day::text, spent;
    else
      return query select true, current_day::text, spent;
    end if;
  end if;
end;
$$;
alter function chronicle_budget_private.reserve_neurons(date,integer) owner to chronicle_budget_owner;
revoke all on function chronicle_budget_private.reserve_neurons(date,integer) from public;
grant execute on function chronicle_budget_private.reserve_neurons(date,integer) to chronicle_budget_runtime;

-- Optional PG/Supabase cache alternative to KV; opaque, role-scoped key computed
-- by trusted caller. Only synthetic demo vectors; no plaintext input retained.
create table chronicle_budget_private.embedding_cache (
  cache_key text primary key check(cache_key ~ '^[a-f0-9]{64}$'),
  entry jsonb not null,
  expires_at timestamptz not null
);
alter table chronicle_budget_private.embedding_cache owner to chronicle_budget_owner;
alter table chronicle_budget_private.embedding_cache enable row level security;
alter table chronicle_budget_private.embedding_cache force row level security;
create policy chronicle_cache_owner_all on chronicle_budget_private.embedding_cache
  for all to chronicle_budget_owner using (true) with check (true);
revoke all on table chronicle_budget_private.embedding_cache from public, chronicle_budget_runtime;

create function chronicle_budget_private.get_embedding(p_key text)
returns jsonb language sql security definer stable set search_path=pg_catalog as $$
  select c.entry from chronicle_budget_private.embedding_cache c
  where c.cache_key=p_key and c.expires_at>statement_timestamp();
$$;
alter function chronicle_budget_private.get_embedding(text) owner to chronicle_budget_owner;
revoke all on function chronicle_budget_private.get_embedding(text) from public;
grant execute on function chronicle_budget_private.get_embedding(text) to chronicle_budget_runtime;

create function chronicle_budget_private.put_embedding(p_key text,p_entry jsonb)
returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$'
    or p_entry is null or jsonb_typeof(p_entry) is distinct from 'object'
    or p_entry->>'key' is distinct from p_key
    or p_entry->>'tenant' is distinct from 'demo'
    or coalesce(p_entry->>'role','') not in ('public','leasing','compliance')
    or p_entry->>'model' is distinct from '@cf/baai/bge-m3'
    or p_entry->>'version' is distinct from 'chronicle-bge-m3-dense-v1'
    or p_entry - array['key','tenant','role','model','version','vector'] <> '{}'::jsonb
    or jsonb_typeof(p_entry->'vector') is distinct from 'array'
    or pg_column_size(p_entry)>100000 then
    raise exception 'Invalid embedding cache entry';
  end if;
  if jsonb_array_length(p_entry->'vector')<>1024
    or exists(select 1 from jsonb_array_elements(p_entry->'vector') e(val)
      where jsonb_typeof(e.val)<>'number') then
    raise exception 'Invalid embedding dimensions';
  end if;
  insert into chronicle_budget_private.embedding_cache(cache_key,entry,expires_at)
    values(p_key,p_entry,clock_timestamp()+interval '1 day')
    on conflict(cache_key) do update set entry=excluded.entry,expires_at=excluded.expires_at;
end;
$$;
alter function chronicle_budget_private.put_embedding(text,jsonb) owner to chronicle_budget_owner;
revoke all on function chronicle_budget_private.put_embedding(text,jsonb) from public;
grant execute on function chronicle_budget_private.put_embedding(text,jsonb) to chronicle_budget_runtime;
commit;
