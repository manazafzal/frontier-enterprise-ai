-- Public portfolio does not issue tenant JWTs. This server-only RPC can access
-- only the seeded fictional demo finance corpus. Real users use chronicle_search
-- with a verified user JWT, RLS and app_metadata; not this demo pathway.
begin;
grant usage on schema chronicle_private to service_role;
grant select on chronicle_private.chronicle_chunks to service_role;
create or replace function public.frontier_demo_search(qvector extensions.vector(128),valid_at date,known_at date)
returns table(id text,tenant text,groups text[],topic text,text text,authority text,
"validFrom" date,"validTo" date,"knownFrom" date,"knownTo" date,source text,version text,cosine real)
language sql stable security invoker set search_path=public,extensions,pg_catalog as $$
select c.id,c.tenant,c.groups,c.topic,c.body,c.authority,c.valid_from,c.valid_to,c.known_from,c.known_to,
c.source,c.version,(1-(c.embedding <=> qvector))::real
from chronicle_private.chronicle_chunks c
where c.tenant='demo' and c.groups && array['finance']::text[] and c.authority='approved'
and c.valid_from<=valid_at and (c.valid_to is null or valid_at<c.valid_to)
and c.known_from<=known_at and (c.known_to is null or known_at<c.known_to)
order by c.embedding <=> qvector,c.id limit 1001; $$;
revoke all on function public.frontier_demo_search(extensions.vector,date,date) from public,anon,authenticated;
grant execute on function public.frontier_demo_search(extensions.vector,date,date) to service_role;
commit;
