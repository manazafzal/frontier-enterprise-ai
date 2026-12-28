-- Apply to the dedicated Supabase project, not an unrelated existing database.
begin;
create table if not exists public.api_cache(
 cache_key text primary key check(length(cache_key)=64),
 source text not null, payload jsonb not null,
 fetched_at timestamptz not null, expires_at timestamptz not null,
 check(expires_at>=fetched_at)
);
create table if not exists public.frontier_receipts(
 id uuid primary key, app text not null, created_at timestamptz not null,
 evidence jsonb not null, signature text not null check(length(signature)=64)
);
create table if not exists public.frontier_nonces(nonce text primary key, consumed_at timestamptz not null default now());
create index if not exists api_cache_expiry_idx on public.api_cache(expires_at);
alter table public.api_cache enable row level security;
alter table public.frontier_receipts enable row level security;
alter table public.frontier_nonces enable row level security;
revoke all on public.api_cache,public.frontier_receipts,public.frontier_nonces from public,anon,authenticated,service_role;
grant select,insert,update on public.api_cache to service_role;
grant insert,select on public.frontier_receipts to service_role;
grant insert on public.frontier_nonces to service_role;
commit;
