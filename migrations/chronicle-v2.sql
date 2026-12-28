-- Run on Supabase when owner-authorized project is available. No service-role token
-- may be used for retrieval; caller JWT's administrator-managed app_metadata
-- holds tenant and groups (never user_metadata).
create extension if not exists vector with schema extensions;
create schema if not exists chronicle_private;
revoke all on schema chronicle_private from public,anon;
grant usage on schema chronicle_private to authenticated;
create table if not exists chronicle_private.chronicle_chunks (
 id text primary key, tenant text not null, groups text[] not null,
 topic text not null, body text not null, authority text not null check(authority in ('approved','draft')),
 valid_from date not null, valid_to date, known_from date not null, known_to date,
 source text not null, version text not null, embedding extensions.vector(128) not null,
 check(valid_to is null or valid_from<valid_to),check(known_to is null or known_from<known_to)
);
alter table chronicle_private.chronicle_chunks enable row level security;
alter table chronicle_private.chronicle_chunks force row level security;
revoke all on chronicle_private.chronicle_chunks from anon,authenticated;
grant select on chronicle_private.chronicle_chunks to authenticated;
drop policy if exists chronicle_read on chronicle_private.chronicle_chunks;
create policy chronicle_read on chronicle_private.chronicle_chunks for select to authenticated
using (authority='approved' and tenant=(auth.jwt()->'app_metadata'->>'tenant')
 and groups && array(select jsonb_array_elements_text(
 case when jsonb_typeof(auth.jwt()->'app_metadata'->'groups')='array'
 then auth.jwt()->'app_metadata'->'groups' else '[]'::jsonb end)));
create index if not exists chronicle_acl on chronicle_private.chronicle_chunks(tenant,authority,valid_from,known_from);
-- Exact cosine ranking over the authorized, temporally eligible corpus.
-- Return up to 1001 rows (application refuses >1000); no truncation silently
-- masks conflicting active records. Local application computes BM25 on the
-- entire returned authorized corpus, then fuses lexical and vector ranks.
create or replace function public.chronicle_search(qvector extensions.vector(128), valid_at date, known_at date)
returns table(id text,tenant text,groups text[], topic text,text text,authority text,
 "validFrom" date,"validTo" date,"knownFrom" date,"knownTo" date,source text,version text,cosine real)
language sql stable security invoker set search_path=public,extensions,pg_catalog as $$
 select c.id,c.tenant,c.groups,c.topic,c.body,c.authority,c.valid_from,c.valid_to,c.known_from,c.known_to,
 c.source,c.version,(1-(c.embedding <=> qvector))::real
 from chronicle_private.chronicle_chunks c
 where c.authority='approved' and c.valid_from<=valid_at and (c.valid_to is null or valid_at<c.valid_to)
 and c.known_from<=known_at and (c.known_to is null or known_at<c.known_to)
 order by c.embedding <=> qvector,c.id limit 1001;
$$;
revoke all on function public.chronicle_search(extensions.vector,date,date) from public,anon;
grant execute on function public.chronicle_search(extensions.vector,date,date) to authenticated;
