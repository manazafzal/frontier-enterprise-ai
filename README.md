# Frontier Enterprise AI

**Would you release a model that gets more answers right but catches fewer alerts?**

I blocked both models in an offline study of 120 messages. Qwen answered 15 more correctly, yet caught 35 fewer alerts. My next experiment tested a supervised classifier and asked what happens when a limited team has to review the flags.

[Replay the original study](https://manazafzal.com.au/release-review/) · [Follow-up classifier and predictions](studies/alert-triage/) · [Architecture](controls/architecture.md) · [Verification runs](https://github.com/manazafzal/frontier-enterprise-ai/actions)

**Manaz Afzal** · Melbourne · [Portfolio](https://manazafzal.com.au/) · [CV](https://manazafzal.com.au/cv/) · [All systems and studies](PORTFOLIO.md)

## Review the implementation

[Shared controls](controls/README.md) · [Operational failure](controls/technical-note.md) · [Comparison across projects](controls/failure-matrix.md) · [Offline experiments](studies/offline-v1/README.md)

Run the comparison from the repository root with Node 22 or later. The script reads recorded results and calls the original release reviewer. No API key is required.

```sh
node studies/alert-triage/review.mjs
```

### Skill assurance: evaluate and govern skill combinations

[Skill assurance extension and evidence](evidence/skill-assurance/README.md).
A controlled scenario shows how two individually passing skills can fail together on a
critical workflow, alongside a separate re-analysis of audited public SkillsBench results
and repeated fresh CPU model inference. A local review journal and opt-in public-read
Gateway guard exercise signed approval, expiry and revocation without deployment authority.
A [bounded real-agent experiment](evidence/skill-assurance/tool-agent/README.md) records
1,200 local workflow executions across two repeated passes. The guard prevents unintended
drafts but model utility remains inadequate, so both release reports BLOCK.

## Three featured systems in this repository

[Run the tests](tests/experiments.test.mjs) · [Eight selected supporting studies](PORTFOLIO.md#eight-selected-supporting-studies)

### Governance and model evaluation

| Decision | Public walkthrough | Local implementation and evidence |
|---|---|---|
| Can an agent complete legitimate work under stricter controls? | [Agent Gateway receipt verifier](https://manazafzal.com.au/frontier/agent-gateway/verify/) | [Architecture](docs/agent-gateway.md) · [1,400 recorded scenarios](evidence/scenario-assurance/gateway/) |
| Does the candidate meet an absolute safety threshold? | [Release Gate](https://manazafzal.com.au/release-review/) | [Reviewer workflow](docs/release-gate-review.md) · [1,200 recorded scenarios](evidence/scenario-assurance/release/) |
| When should a reviewer wait for more evidence? | [Decision Register classifier](https://manazafzal.com.au/decision-register/v3/#workbench) | [Local review workflow](docs/decision-register.md) · [Governance pack](web/decision-register/governance/governance-pack.md) · [1,476 recorded scenarios](evidence/scenario-assurance/register/) |

### The three other featured systems

- [Incident Atlas](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/incident-atlas/v3): controlled fault investigation; incomplete traces require review.
- [DataChronos](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/datachronos/v3): immutable point-in-time accounting and independent reconciliation.
- [ProofWeave](https://github.com/manazafzal/proofweave): reviewer-capacity scheduling under uncertain correction requirements.

## The original 120-message study

SmolLM2 escalated every valid message. Qwen missed 40 of the 60 messages labelled as alerts. These are study-defined categories drawn from Banking77.

| Recorded run | Correct out of 120 | Alerts caught out of 60 | False alarms | Invalid responses |
|---|---:|---:|---:|---:|
| SmolLM2-135M-Instruct | 55 | 55 | 48 | 17 |
| Qwen2.5-0.5B-Instruct | 70 | 20 | 10 | 0 |

[Try the release review](https://manazafzal.com.au/release-review/) · [Inspect the paired results](evidence/phase4/model-benchmark/RESULTS.md) · [See the revised gate](evidence/rectification-release/)

To verify the counts from recorded predictions using Node.js 22 or later, run this from the repository root. It requires no model download or API key.

```sh
node --test tests/portfolio-evidence.test.mjs
```

### What the evidence supports

- **Agent Gateway** recorded 0 of 36 scripted objectives under strict controls. Twelve cases stopped before exposure. Clean task completion fell from 3 of 3 to 1 of 3, including two failed legitimate writes. This measures deterministic trace replay.
- **Release Gate** counts invalid responses as incorrect. A separate 240-case experiment lost its original raw file. A repeat on the same frozen inputs reproduced the retained decision with a new raw file. The candidate caught 42 of 120 alerts and both models were blocked. [Recovery protocol and limitations](evidence/fresh-release-gate-repeat/README.md)
- **Decision Register** uses fictional examples. The public classifier illustrates disclosure scope. Independent approval and versioned records run in the local service. A hold indicates missing facts and carries no legal or tenancy decision.

I directed this independent research using AI tools to implement and test the systems. The portfolio offers limited demonstrations. The local projects explore additional controls. All results describe research settings and provide no certification or production validation.

<details>
<summary><strong>Developer guide, additional studies and verification</strong></summary>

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

## Selected supporting studies

| Product | Core engineering | Public application |
|---|---|---|
| FilingVerifier | Multi-filing GAAP normalization, exact integer checks, SEC EDGAR provenance | [Run](https://manazafzal.com.au/frontier/?app=filingverifier) |
| GridShift Live | Historical VIC1 holdout, reserve tail risk and separately sourced NEMPulse/weather context | [Run](https://manazafzal.com.au/frontier/?app=gridshift-live) |
| CausalGuard | Covariate balance, positivity, stratified average effect and paired difference-in-differences | [Run](https://manazafzal.com.au/frontier/?app=causalguard) |
| LedgerTrace | Integer-cent reconciliation, idempotency and account journal links | [Run](https://manazafzal.com.au/frontier/?app=ledgertrace) |
| LabelForge | Deterministic synthetic reviewer agreement and adjudication | [Run](https://manazafzal.com.au/run/?app=labelforge) |

See [retention notes](docs/retention.md) for predecessor implementation and evidence files retained internally.

## Architecture and verified evidence

**4,076 recorded scenarios** across the three featured systems here, part of the 7,940-case cross-repository automated verification campaign. See the [recorded results and provenance](evidence/scenario-assurance/README.md). These are automated public-data-derived and simulated scenarios, not independent human validation or customer deployments.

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

- `apps/`: decision engines, evaluation logic and supporting modules.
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

## Local role-aware retrieval

The [Chronicle v2 ACL](docs/chronicle-v2.md) maps selectable fictional roles on the server; database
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

</details>
