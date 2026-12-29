# Chronicle Phase 6: optional dense embeddings and hard reservation guard

This is a **refactor candidate**, not an active Workers AI deployment. No provider invocation,
paid API, Cloudflare binding/route, Supabase project or hosted database was changed. The current
local default is deterministic BM25-only, never fake semantic embeddings.

## Provider contract and provenance

- Cloudflare's [BGE-M3 binding usage example](https://developers.cloudflare.com/workers-ai/models/bge-m3/)
  identifies the model as `@cf/baai/bge-m3`, passes an ordered array with
  `AI.run(model,{text:[...]})`, reports a 60,000-token context, and links model limits.
- Cloudflare's [model pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
  (checked December 29, 2026) lists **1,075 neurons per million input tokens** for BGE-M3,
  10,000 free neurons per day, reset at 00:00 UTC. Free and Paid differ; paid accounts can exceed
  the allocation. This change must never upgrade billing or intentionally exceed that free limit.
- BAAI's [upstream model card](https://huggingface.co/BAAI/bge-m3) identifies 1,024 dense
  dimensions. Its upstream sequence length (8,192) differs from the provider catalogue's context.
  The adapter uses the more conservative 60,000-token Cloudflare ceiling for budget math.
- Cloudflare's model page currently shows a binding text-array example while its
  [raw synchronous schema](https://developers.cloudflare.com/workers-ai/models/bge-m3/sync-input.json)
  names contexts/query and the raw output schema is an async request ID. We follow the binding
  example, validate only dense positional `data` arrays (and exact `shape` if supplied), check
  finite nonzero 1,024-dimensional vectors, and never reinterpret a reranking or async result.
  **The provider contract remains unverified against live inference**. Before future authorized
  enablement, recheck official billing/schema and validate one consented synthetic smoke test.
  Unknown/changed response structures fail lexical-only rather than guessing.

## Access boundary and cache

The Chronicle caller determines the server-controlled synthetic role, filters authorized documents
by tenant, group, authority and both temporal dates, then invokes `embed(texts,{tenant:'demo',role})`
only for allowlisted fictional data/queries. The adapter enforces the demo tenant and enumerated
roles (public, leasing, compliance), maximum 32 text inputs, and 4,096 UTF-8 bytes per text.
**It is not a PII detector**; only the caller has the context necessary to reject arbitrary user input,
and no actual tenant/AML records should be sent to a provider.

Cache keys hash a tuple of model ID, version, tenant, role and exact contents. The cache holds
only a key, model/version, role/tenant and a validated normalized vector, not plaintext.
Role changes cannot reuse another role's cache entry. Duplicate text in the same batch is
deduplicated, and all-cache-hit batches make no reservation or AI call. A different role
must reserve on miss even for identical text. Unknown/mismatched or malformed cached entries
are misses. Expiry is 24 hours in Workers KV or PostgreSQL; cache retention cleanup of expired
PostgreSQL records is a future operation, and actual real data are prohibited.
KV's eventual consistency may cause duplicate misses; it is **never the budget authority**.

## Actual bound, caveats and deployment configuration

For every uncached distinct text, reserve **70 neurons** first:
\(\lceil 60000 × 1075 / 1000000 \rceil = 65\) plus 5 neurons of conservative allowance.
This deliberately pessimistic whole-neuron reservation avoids a speculative tokenizer estimate.
It supports at most 142 new unique texts/day at 70 neurons each (9,940 reserved; 60 unreserved).
A batch reserves atomically for all misses on the database clock. There are no refunds (including
provider failures, invalid responses, deadline expiry and UTC rollover), no retries, and no
client-chosen cap, model or budget identity. A guarded upsert and CHECK ensure the shared
**application reservation ledger** never exceeds 10,000 in a UTC day. The adapter and the
database reject new reservations in the last five minutes of the UTC day and compare the day
again after reservation. The 15-second response-wait deadline is not a guarantee of cancellation;
unknown provider charges stay reserved. Actual provider billing timestamps and pricing may
differ/change, and unrelated apps on the same Cloudflare account can consume the shared quota.
This is not an account-wide metering guarantee or permission to buy a paid plan. Keep the account
on the Free plan and recheck pricing/other usage before any authorized future activation.

A future **authorized** Worker configuration requires:
1. `CHRONICLE_BGE_M3_ENABLED=1` (default off) plus the `AI` binding.
2. Private route-less service binding `CHRONICLE_EMBEDDING_BUDGET` to a backend using
   `createBudgetServiceHandler(createPgEmbeddingStore(queryable))`. It exposes only the internal
   fixed endpoint `https://chronicle-budget.internal/reserve`, no public route or unauthenticated
   network endpoint. The service uses server-held credential for a restricted private PG runtime
   role. The migration is **not applied to hosted databases** and requires a future explicit approval.
   A real production connection/Worker service binding has not been configured or tested.
3. `CHRONICLE_EMBEDDING_CACHE` Workers KV namespace via `createKvEmbeddingCache`, or an
   explicitly wired private PostgreSQL/Supabase-compatible `createPgEmbeddingCache(queryable)`.
   Both store the same role-scoped validated format. No service-role or anonymous Data API exposure.
4. Revalidate the synthetic-only role/query boundary. No arbitrary input or customer records.

If any dependency, reservation, date, provider result or cache access fails, the adapter returns
`vectors:null, mode:'BM25_ONLY'`, and the caller ranks only lexical evidence. No partial vector/fake
embedding path. Live inference remains pending deployment bindings and provider verification.

## Local test evidence

`node --test tests/bge-m3.test.mjs` uses an explicitly labelled **test-double provider**, not
Workers AI. Covers missing configuration, exact model and dimensional validation, cache hits/cost,
cross-role isolation, atomic reserve result and UTC rollover guard, provider error, malformed
output, deadline, cache/input corruption and private binding schema validation.

`bash tests/run-bge-m3-postgres.sh` launches a disposable genuine local PostgreSQL cluster
(loopback only, trust limited to this disposable test), installs the private migration,
and runs 40 concurrent reservations across 40 verified separate backend PIDs.
33 of 40 requests of 300 neurons succeeded (9,900 reserved); seven denied. A further
100 reached precisely 10,000; the next unit denied. Past/future UTC dates and invalid amounts
are denied; restricted runtime cannot mutate/read the ledger or cache directly,
and an untrusted role cannot execute its function. Test-double provider with actual PG cache:
70 first reserve, warm zero increment, cross-role 70, two provider calls. See logs in
`evidence/phase6/`. No provider token usage was measured because no real model was called.
