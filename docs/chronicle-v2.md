# Chronicle v2 — bitemporal evidence desk
## Scope and decision
A policy can be corrected retroactively. Chronicle separately filters when a record
was effective and when it was known to the organisation. Half-open date windows,
approved status and access groups are evaluated before ranking, cache access or
embedding. It returns exact evidence or abstains; it does not offer legal advice
or certify compliance.

The publicly selectable demo roles are **public** (default), **leasing** and
**compliance**. Their group lists are fixed on the server and nested. This is a
closed fictional corpus with a public OAIC guidance paraphrase, not authenticated
user access or a multi-tenant production service. The caller cannot supply tenant,
groups, identity, vectors or other control fields. Never populate this demonstration
path with real customer or tenant data.

The OAIC APP 1.7–1.9 fixture uses a 10 December 2026 effective and demo-known date
and cites [OAIC's APP 1 Guidelines](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information).
That fixture is a short paraphrase, not an official quotation or legal assessment.
It is deliberately unavailable before the commencement boundary; this does not
claim the OAIC first published the guidance on that date.

## Retrieval and isolation
BM25 (k1=1.2, b=.75) is the deterministic offline engine. The old SHA-256 lexical
feature vector is removed from the active path. Optional real BGE-M3 vectors
(1024-dimensional) are combined with lexical ranking using RRF (k=60); malformed
or unavailable vectors fall back to BM25 only. At least .55 query-term coverage,
nonzero BM25, and no competing active record for the topic are required. These
heuristic thresholds are not calibrated probabilities. A citation binds the
exact returned text to SHA-256 and names its temporal boundaries and source.

Run `run({query,validAt,knownAt,demoRole,mode},ctx)`. Explicit fixture mode is
always offline. A configured scoped database is used in live mode, otherwise
abstain; it never silently falls back to fixtures. `migrations/chronicle-demo-v2.sql`
creates an isolated private-schema synthetic corpus, FORCE RLS, dedicated NOLOGIN
owner and narrow bounded RPC. The RPC derives the group list from the server
allowlisted role, constrains tenant and both dates, excludes drafts, and returns
only eligible rows. There is no legacy broad or feature-hash RPC fallback. The
application repeats filters and verifies all returned metadata against the pinned
fixture before rank or embedding; over-cap, duplicate, unknown or mutated rows
are refused.

The worker bridge uses a server-only credential with access to the bounded
synthetic RPC (the service credential itself is project-wide, not a real user
identity). Its direct table access is revoked in the new schema. In a real
deployment, use distinct least-privileged service credentials, authenticated
memberships, revocation, isolation and audited ingestion.

## Neural embeddings and budget
BGE-M3 is designed for the Cloudflare Workers AI binding with explicit
`CHRONICLE_BGE_M3_ENABLED=1`, durable atomic budget service and optional
role-scoped KV cache. Only allowlisted exact preset queries and pinned evidence
may be passed; arbitrary pasted text stays lexical. The daily 10,000-neuron
guard must succeed before any call. No live binding is enabled, no external AI
was invoked, and the new migration was not applied to any hosted database.

## Reproduction and historical evidence
Run `node --test tests/chronicle-v2.test.mjs` and
`bash tests/run-chronicle-postgres.sh` with a local PostgreSQL 17 installation.
The latter uses a disposable loopback database; it verifies SQL row parity across
roles and temporal boundaries, the public role switch, invalid-role denial and
table/RPC grants. Never point it at a hosted database.

The separate legacy Chronicle public benchmark used pinned NIST AI 100-1,
NIST AI 600-1, OMB M-25-21 PDF snapshots (120 parsed pages, 616 chunks, 54 held-out
cases). Historical BM25 and LSA-hybrid were each strict 40/54, with 10/10 negative
abstentions. All 14 failures are retained in the historical
`rag-public-benchmark` evidence; this is **not** a Phase 6 or BGE-M3 score.
A new independently labelled benchmark and real provider deployment verification
are needed before making any accuracy or production claim.

The candidate browser also rejects legacy responses missing the exact selected demo role and retrieval
mode; a stale hosted API cannot be rendered as newly scoped evidence. This was exercised with the
actual fixture engine result and deliberately stripped scope metadata in the browser race test.
