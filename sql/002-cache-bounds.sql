-- Cache storage bounded across all six public feeds; service account only.
begin;
grant delete on public.api_cache to service_role;
create or replace function public.frontier_cache_put(p_key text,p_source text,p_payload jsonb,p_fetched timestamptz,p_expires timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_key !~ '^[0-9a-f]{64}$' or p_source not in ('nvd','cisa-kev','openfda','sec-edgar','nempulse','open-meteo') or
    p_expires < p_fetched or p_expires-p_fetched>interval '1 day' or
    octet_length(p_payload::text)>8388608 then raise exception 'invalid cache entry'; end if;
 perform pg_advisory_xact_lock(8675309001);
 insert into public.api_cache(cache_key,source,payload,fetched_at,expires_at)
 values(p_key,p_source,p_payload,p_fetched,p_expires)
 on conflict(cache_key) do update set source=excluded.source,payload=excluded.payload,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at
 where public.api_cache.fetched_at<=excluded.fetched_at;
 delete from public.api_cache where fetched_at < now()-interval '7 days';
 delete from public.api_cache where cache_key in(select cache_key from public.api_cache order by fetched_at desc,cache_key offset 24);
end $$;
revoke all on function public.frontier_cache_put(text,text,jsonb,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.frontier_cache_put(text,text,jsonb,timestamptz,timestamptz) to service_role;
commit;
