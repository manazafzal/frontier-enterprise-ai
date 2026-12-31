# Decision Register: admission and evidence controls

**Problem:** A fictional disclosure-policy draft can be submitted while its
evidence is incomplete or nobody is available to check it. The earlier local
workflow version bound approval to scope and version, but had no reviewer queue
cap or explicit evidence-completeness envelope.

This addition is a local, authenticated research workflow; no real tenant,
customer, policy, applicant, compliance certification or human effectiveness is
claimed. The evidence-only public source handler remains HOLD and does not
accept review submissions. The deployed shared public workbench is unchanged.

## Seven reproducible operational cases

| Situation | Recorded result | Why it matters |
|---|---|---|
| Company-only declaration with unknown impact | HOLD, missing significant and independent review | A negative declaration cannot mask another unknown |
| Personal guarantor categories added to company workflow | HOLD, missing category evidence | Unsupported policy disclosure is not cleared |
| Author is the only configured reviewer | HOLD, NO_INDEPENDENT_REVIEWER | No self-review shortcut |
| Four pending reviews, fifth draft | Durable CAPACITY_HELD; retry at three pending admits | No queue overcommit |
| Vendor version changes after role approval | Reopened DRAFT / HOLD, old digest changes, approval cleared | No stale approval reuse |
| Complete fictional scope gets separate role approval | Conditional DISCLOSURE_REVIEW, marked recorded locally | Exact evidence chain is auditable; no external action |
| Queue observation unavailable | HOLD, UNKNOWN | Missing operational evidence is not capacity |

[Exact inputs](../../fixtures/decision-register-control-cases.json) contain
explicit expected decisions, completeness counts and reason/capacity controls.
[Exact outputs](named-cases.json) include input summaries, complete transition
bodies, event/previous hashes, evidence digest, approval excerpt,
replay-chain checks and per-case residual risk. The named cases use fixed
fictional UUIDs, UTC timestamps and actors. They do not represent human testing
or seven production cases. These seven cases are new artifact instances, not
added retrospectively to the published 1,476 historical campaign scenarios.

The native loopback HTTP/actual PostgreSQL acceptance test separately covers the
new queue and durable approval boundary, including seven concurrent distinct
records competing for four review places. Baseline behavior reproduced seven
admissions instead of four, entry into review with no independent reviewer, and
absence of a versioned evidence envelope. The fixed implementation admits four,
persists three HOLDs, releases admission capacity upon approval, and permits a
single exact retry without duplicating events. A separate unknown-capacity fixture
tests the pure boundary failure; actual database absence returns HTTP 503 as
covered by the native integration test.

## Reproduce (free and offline)
From the Frontier repository root, using pinned npm dependencies and a local
PostgreSQL installation:

```sh
npm ci
node scripts/decision-register-control-evidence.mjs --verify
node --test tests/decision-register-control.test.mjs
npm run test:decision-register-db
node --test studies/decision-register-v3/tests/human-style.test.mjs studies/decision-register-v3/tests/semantic.test.mjs
bash studies/decision-register-v3/tests/run-local.sh
sha256sum -c evidence/decision-register-control/SHA256SUMS
```

The PostgreSQL runners use disposable local databases; never apply them to a
hosted customer database. The named-case runner verifies frozen exact output,
not just expected status labels. The public handler test executes the actual
source handler with a fixture transport and checks all eleven curated source
cases remain HOLD (no live network or provider inference).

## Storage and verification
- Scope, fictional declaration evidence hashes and fixture hash, missing
  declarations and review, conditional outcome, record version and observed
  capacity are durable in the private record projection; append-only event
  history binds the projection and preceding digest.
- Each approved projection retains the separate actor, approved version,
  historical scope hash and exact control evidence digest. Material changes
  invalidate approval, and legacy approvals must reopen under the new contract.
- Capacity has a workspace-level serialized admission seam under PostgreSQL
  transaction lock. The hard bound is four IN_REVIEW records per workspace.
  Reviewer count means configured independent fictional roles, not human
  availability. Approval, return or material reopen releases a queue place.
  The recorded capacity snapshot describes **pre-transition** occupancy, not
  a future reservation or live dashboard.
- No unrestricted input, document, source URI, approval identity, queue occupancy
  or caller-selected workspace is trusted. The private endpoint only accepts
  bounded fictional case declarations from configured local bearer actors.
- Receipt hashes are unkeyed SHA-256, not digital signatures. Event consistency
  checks detect accidental and partial mutation. They cannot exclude an actor
  with privileges to rewrite all data and hashes or provide third-party timing.

## Residual risk
The completeness measure is an exact count of eight declared-or-inapplicable
criteria plus one independent fictional review. It is not probability,
confidence, semantic entailment, professional judgment or evidence of a real
human review. The public exact-span proposer reports supported curated proposals
separately, with all confirmations unset. Real evidence collection, genuine
reviewer scheduling, actual identity, role lifecycle, policy-source semantics,
automated queue ageing or cancellation, externally anchored verification and
qualified legal interpretation remain unimplemented. The four-slot occupancy
cap applies to the single upgraded local service protocol, not a production
multi-tenant load guarantee or direct privileged SQL writes.
