# Frontier Enterprise AI

Independent AI-assisted assurance research by Manaz Afzal. The three flagship systems below are
working local research implementations with reproducible evidence, distinct from the older bounded
guest services deployed at [manazafzal.com.au](https://manazafzal.com.au/). They are not customer
deployments, certification, production model validation or unaided personal engineering.

## Three flagship systems

| System | What it investigates | Evidence and how to run |
|---|---|---|
| **Agent Gateway** | Local MCP tool-call oversight, PostgreSQL replay checks, signed receipts | [Gateway architecture](docs/agent-gateway.md) · [Scripted attack and utility caveats](evidence/rectification-release/) |
| **Release Gate** | Absolute model quality plus paired release review | [Reviewer workflow](docs/release-gate-review.md) · [Original offline experiment](evidence/phase4/model-benchmark/) · [Current reassessment and one-answer veto](evidence/rectification-release/) · [240-case reproducibility repeat](evidence/fresh-release-gate-repeat/) |
| **Decision Register** | Fictional APP 1.7–1.9 disclosure scope, independent approval and auditable versioned records | [Local guide](docs/decision-register.md) · [Governance pack](web/decision-register/governance/governance-pack.md) · [Verification](evidence/rectification-phase3/GATE3.json) |

**Read the results with their limitations.** Neither tested model is releaseable under the
recorded rubric: the baseline escalated all 103 valid outputs (17 invalid), while the candidate
missed 40 of 60 security-positive messages. The reworked gate blocks a one-answer model on
mixed-label evidence. AgentDojo is deterministic trace replay: 0/36 defended attack objectives,
but 12 cases never encountered injected text, clean utility fell 3/3 → 1/3, and both legitimate
write tasks failed. [Full corrected evidence and raw-source links](evidence/rectification-release/).
Decision Register holds unknown or unsupported disclosure facts; its current local workflow is
not legal advice, a tenancy decision, live customer IAM or a production disclosure service.

[Latest continuous integration runs](https://github.com/manazafzal/frontier-enterprise-ai/actions).
The raw historical benchmark files remain unchanged. A 240-case offline reproducibility repeat on identical recovered frozen cases again BLOCKED both models: the baseline escalated all 218 valid outputs; candidate recall was 27/60 priority and 15/60 standard. The retained original gate and newly generated repeat gate agree in every field except the raw artifact digest. The original raw file was lost; repeat outputs are supplied explicitly, not described as a new unseen validation. [Repeat raw evidence and protocol](evidence/fresh-release-gate-repeat/README.md). The local reviewer workflow separates each model's absolute quality, paired comparison and intended-data coverage; relative improvement alone cannot pass.

## Run the applications

**Requirements:** Node.js 22 or later. Python 3 is optional for the independent SQLite concurrency test. Offline tests require the pinned npm dependencies, but no paid model API.

```sh
npm ci
npm test
npm start
# Open http://127.0.0.1:8787/frontier/
# Optional separate concurrency proof
npm run test:ledger-sqlite
```

The local server uses an ephemeral cache. It will not connect to the production database or sign receipts unless separately configured with your own server secrets. The full cinematic artwork and site navigation are served from the hosted portfolio, not bundled here.

## Additional server-executed research studies

| Product | Core engineering | Public application |
|---|---|---|
| PatchProof | CVE applicability, dependency closure and remediation gate; NVD and CISA KEV metadata | [Run](https://manazafzal.com.au/frontier/?app=patchproof) |
| AdverseSignal | PRR/ROR, confidence intervals and stratified safety checks; OpenFDA authentication needed for live aggregate queries | [Run](https://manazafzal.com.au/frontier/?app=adversesignal) |
| FilingVerifier | Multi-filing GAAP normalization, exact integer checks, SEC EDGAR provenance | [Run](https://manazafzal.com.au/frontier/?app=filingverifier) |
| MCP-Firewall | Mock tool-call taint policy, HMAC-scoped approvals and replay tests | [Run](https://manazafzal.com.au/frontier/?app=mcp-firewall) |
| EvalDiff | Independent absolute quality and intended coverage; unchanged paired Tango and cost uncertainty (local review workflow) | [Run](https://manazafzal.com.au/frontier/?app=evaldiff) |
| Chronicle v2 | Bi-temporal access control, PostgreSQL pgvector, BM25/RRF and refusal; fictional seeded corpus | [Run](https://manazafzal.com.au/frontier/?app=chronicle-v2) |
| GridShift Live | Historical VIC1 holdout, reserve tail risk and separately sourced NEMPulse/weather context | [Run](https://manazafzal.com.au/frontier/?app=gridshift-live) |
| CausalGuard | Covariate balance, positivity, stratified average effect and paired difference-in-differences | [Run](https://manazafzal.com.au/frontier/?app=causalguard) |

**Supporting upgrade:** [LedgerTrace](https://manazafzal.com.au/frontier/?app=ledgertrace) reconciles integer cents, append-only adjustments, idempotency and SHA-256 account journal links. PostgreSQL transactional append has been tested; public runs remain isolated per request. The other 16 supporting systems run as browser-adapted research implementations; their deeper server integration is ongoing. See the [supporting research catalog](https://manazafzal.com.au/frontier/).

## Architecture and verified evidence

```
Browser -> Cloudflare Worker (bounded validated input)
              -> deterministic decision engine
              -> allowlisted public API adapter -> source provenance
              -> authenticated Supabase bridge -> PostgreSQL cache / receipt
              -> private fictional Chronicle pgvector corpus
```

- Historical deployment snapshot: 156 passing Node tests as of Dec 28, 2026, plus independent SQLite retry-concurrency test. Current source verification is in the CI runs linked above.
- Dedicated Supabase PostgreSQL project in Sydney; six tables enforce row-level security, and server-only cache/receipt/nonce/ledger permissions are restricted.
- Historical bounded guest deployment: nine engines completed live site API runs with HMAC-signed receipts persisted; five live source types cached. Fresh and cached SEC evidence independently checked.
- Chronicle uses a fixed fictional demo identity in public, not real end-user JWT sessions. Database role tests verify tenant isolation; real authentication is a future integration.
- No raw caller input is written to shared audit receipts; only hashes and run metadata. Do not submit confidential/patient/customer data.

## Repository layout

- `apps/`: nine engine modules.
- `fixtures/`, `supporting-browser/fixtures/`: frozen extracted JSON inputs; see [fixture provenance](fixtures/README.md).
- `tests/`: unit, edge-case and concurrency tests.
- `docs/`: per-engine methods, observed results, limitations, deployment needs.
- `sql/`, `migrations/`: scoped PostgreSQL schema, RLS and RPCs.
- `supabase/cache-bridge.ts`: dependency-free Edge Function bridge template. Generate and store a high-entropy credential server-side; replace the digest placeholder at deploy, never commit a secret.
- `server-core.mjs`, `worker.mjs`, `bridge-store.mjs`: server gateway and database adapter.
- `web/`: product catalog, inputs and evidence panels.
- `supporting-browser/`: earlier browser-adapted research systems. Includes historical/controlled figures and intentionally explicit scope limitations.

## Scope and limitations

These are independently built AI-assisted portfolio systems and research prototypes, not customer deployments, an audit opinion, clinical software, network scanning, actual billing, or grid control. Synthetic, archived, public live, and cached evidence are distinguished. Provider requests are server-side, allowlisted and bounded. A failed input or unavailable source never becomes a fabricated result. No claim of independently human-labelled datasets where fixtures were authored. See per-project documentation before interpreting a gate.

Public visibility is for review and reproduction; no additional software license is granted here.

## Source formatting checks

Phase 1 uses Prettier 3.6.2 (95-column width), ESLint 9.39.1, and Black 25.11.0 (100-column width). Current runtime and verification use the pinned npm dependencies. To reproduce these optional development checks:

```sh
npx --yes prettier@3.6.2 --check "**/*.mjs" "**/*.ts"
npx --yes eslint@9.39.1 .
python -m black --check --line-length 100 --target-version py312 tests/ledgertrace_sqlite.py
```

The fixture JSON files are excluded from formatting: they preserve the historical embedded payload byte-for-byte (plus one final newline).

## Agent Gateway: local protocol and receipt verification

Local MCP 2025-11-25 proxy, PostgreSQL atomic reservation, Ed25519 Web Crypto verification,
and deterministic AgentDojo trace replay with retained utility regressions. See
[Agent Gateway](docs/agent-gateway.md), [database](docs/agent-gateway-postgres.md),
[receipts](docs/agent-receipts.md) and [AgentDojo evidence](evidence/phase5/agentdojo/).
The new transport is loopback research only; legacy fixture services and live production are unchanged.

## Decision Register and local role-aware retrieval

[Decision Register](docs/decision-register.md) is a local fictional disclosure walkthrough based
on the Privacy Act APP 1.7–1.9 commencement and official OAIC/AUSTRAC sources. The
[Chronicle v2 ACL](docs/chronicle-v2.md) maps selectable fictional roles on the server; database
fetches use a new private scoped corpus, with pinned metadata checked before retrieval.
The [BGE-M3 adapter](docs/chronicle-bge-m3.md) has a PostgreSQL atomic 10,000-neuron UTC daily
reservation cap, role-scoped cache and deterministic BM25 fallback. Binding is inactive and provider
contract verification awaits approved deployment. Historical Chronicle 40/54 and Lease Evidence
remain unchanged. No hosted migration, legal determination or paid API use.

Local disposable PostgreSQL checks: npm run test:chronicle-acl, npm run test:chronicle-budget,
npm run test:chronicle-worker (uses a provider test double only).

## Decision Register — durable local review workflow

The public portfolio remains a browser-only classifier. A separate loopback
PostgreSQL research service now supports versioned fictional intake, conservative
HOLD handling for missing scope/draft evidence, independent mock-actor review,
version-bound approval, locally recorded status, material-change reopening and
verified hash-linked audit export. See the [implementation and operational boundaries](docs/decision-register.md),
[local operator instructions](web/decision-register/governance/local-run.md) and
[governance pack](web/decision-register/governance/governance-pack.md).

```sh
npm ci
npm run test:decision-register-db
python tests/decision-register-demo-smoke.py
npm run demo:decision-register
```

The launcher requires local PostgreSQL tools, creates a disposable password-protected
database and removes it on shutdown. The local actor tokens are generated at runtime,
never stored in the repository. No customer data, hosted service, real external
publication, legal opinion, compliance certification or paid API is involved.
