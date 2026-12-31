# ProofWeave

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Reserve a feasible synthetic reviewer schedule against declared joint correction bounds.
- **Forbidden:** Unbounded uncertainty, stale approval, overbooking, unauthorized execution or promise of optimality outside bounds.
- **Required evidence:** Immutable compiled input with explicit maxima, exact solver/verified plan, fresh signed approval, current roster and fences.
- **Incomplete evidence:** Unknown, malformed, contradictory or unsupported bounds.
- **Fail closed:** COMPUTE_WITHHELD on unknown/search or time exhaustion; HOLD/PARTIAL for verified capacity infeasibility.
- **Hard bound:** 1–4 drafts, 1–3 reviewers, 2–8 slots, at most eight worlds, 0–2 correction tasks per draft; 1,250,000 nodes and 2s deadline.
- **Native evidence/receipt:** Signed committed native reservation events, evidence hashes and transactional outbox; portable case receipt is a checksum.
- **Engineering choice:** Add joint maximum-demand world to immutable case, not a probabilistic approximation; verify with independent exact solver.
- **Residual risks:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand. Public read-only curated fixtures unchanged; unknown real effects require external reconciliation.
- **Pinned runtime dependencies:** Node 22+, pinned v3/package-lock.json, disposable PostgreSQL 17.12 verified.

## Operational cases

### tail-01
- **Input:** Two possible correction obligations
- **Recorded decision:** ADMIT_ALL. Two extra review slots and case digest changed.
- **Why it matters:** Reserve the full envelope before promising capacity.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `c57c0b0779866a161a5612299642c2dfb56e1553e6f0b3edfa31d7554ad2e224`

### tail-02
- **Input:** Limited correction capacity
- **Recorded decision:** HOLD. NO_FEASIBLE_INDIVIDUAL_PLAN.
- **Why it matters:** Do not admit work on mean-case feasibility.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `966b2e6949318c7465db51635613696551492a2fd841fb3d93d8960e0bbaa147`

### tail-03
- **Input:** Two corrections can occur together
- **Recorded decision:** PARTIAL. Only higher-priority b admitted.
- **Why it matters:** Joint worst permitted workload prevents overbooking.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `7331c9a72995dc41c70fb876d5af897cd4397e29a5838ab7fdb8779957ca9645`

### tail-04
- **Input:** Tail bound missing/null
- **Recorded decision:** COMPUTE_WITHHELD. TAIL_BOUND_UNKNOWN; no plan.
- **Why it matters:** Unknown uncertainty cannot be treated as zero.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `572e62d9f97753a212a345570e9cf26ff8dddfa0b454afa00b6cf438d333687d`

### tail-05
- **Input:** Contradictory or outside-solver bound
- **Recorded decision:** COMPUTE_WITHHELD. TAIL_BOUND_OUTSIDE_SOLVER; TAIL_BOUND_CONTRADICTS_DECLARED_WORLD.
- **Why it matters:** Reject unsafe capacity policy.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `5d984ddf856aa6e7429528517cc2805a1f3a275d0a579dd79d48f04cbab76dba`

### tail-06
- **Input:** Already present maximum-demand world
- **Recorded decision:** READY_FOR_SIGNED_APPROVAL. Eight worlds retained; exact existing w7 reused.
- **Why it matters:** Do not silently discard existing scenarios.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `dd6f01155c9d57deac759298446fadb9f54e20861981a442bb2611dbb63d37ae`

### tail-07
- **Input:** Deterministic search limit reached
- **Recorded decision:** COMPUTE_WITHHELD. SEARCH_BUDGET distinct from deadline.
- **Why it matters:** Compute exhaustion is not evidence of infeasibility.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/tail-capacity.test.mjs`
- **Evidence envelope:** `ab2b59e3a09a80b3f5430f3b146dd7b851db0cb6b864f55760283d503a808063`

### tail-08
- **Input:** Fresh signed compiled case; stale uncompiled approval rejected; cancellation releases reservations
- **Recorded decision:** CANCELLED. Stale approval denied; three held slots all released; database audit valid.
- **Why it matters:** Reservations and approvals cannot survive changed evidence.
- **Residual risk:** Declared synthetic uncertainty bound, not calibrated probability or observed human reviewer demand.
- **Replay source:** `v3/tests/postgres.test.mjs`
- **Evidence envelope:** `9c8e1aedc16be4e46ac1c383c4d77d58983d32194a9ed255f74a98c7f557db69`

## Reproduce

- From `v3`: `node --test tests/tail-capacity.test.mjs`
- From `v3`: `bash tests/run-postgres.sh`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/shared-proof-evidence.json
- conflicting_evidence: TESTED — controls/injections/shared-proof-evidence.json
- late_data: NOT_APPLICABLE — Immutable case and correction worlds are not arrival-ordered event streams
- missing_field: TESTED — controls/injections/shared-proof-evidence.json
- schema_drift: TESTED — controls/injections/shared-proof-evidence.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
