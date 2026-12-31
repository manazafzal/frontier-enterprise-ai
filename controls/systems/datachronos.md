# DataChronos

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Reconstruct and audit bounded local integer financial ledgers at recorded and effective coordinates; stage late adjustments.
- **Forbidden:** Live accounting changes, unreviewed amendments, production financial advice.
- **Required evidence:** Valid source ledger, expected head, review digest, explicit treatment, integer event data.
- **Incomplete evidence:** Missing or stale review, missing source, incorrect account code or digest.
- **Fail closed:** Quarantine closed-period updates; HOLD on invalid/missing evidence; SUPERSEDED on head mismatch; preserve audit pending after commit.
- **Hard bound:** 100 pending quarantine records; owner-only queue; exact ledger validation.
- **Native evidence/receipt:** Native per-revision previous/new digest and reason, Python independent check; unkeyed hash linkage, not external signing.
- **Engineering choice:** Add owner-only optional quarantine and append-only lineage without rewriting legacy API or historical evidence.
- **Residual risks:** Not enforced on legacy apply path. Owner-only local workflow, not actual period close accounting or external attestation.
- **Pinned runtime dependencies:** PostgreSQL 17.12 locally; Python 3.12 and repo requirements.

## Operational cases

### Invoice arrives after close
- **Input:** {"event": {"account": "DG Road Transport Group", "amount_pence": 23456, "effective_on": "2025-12-07", "event_id": "synthetic-q-late", "op": "insert"}}
- **Recorded decision:** HOLD. {"reason_code": "CLOSED_PERIOD_LATE_ARRIVAL", "request_hash": "0d23a5fce125035d618f7834b5a2d7fa72a9d881ae75243c9f90fb3248f5756d", "status": "HOLD"}
- **Why it matters:** The frozen public balance does not change while late evidence awaits treatment.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `d3ecbd264199b9ba914e350cc068384c5055c63290874de2112edf11a57e55b2`

### Review digest or accounting treatment mismatches
- **Input:** {"key": "late-first-01"}
- **Recorded decision:** HOLD. {"reason_code": "CLOSED_PERIOD_LATE_ARRIVAL", "request_hash": "0d23a5fce125035d618f7834b5a2d7fa72a9d881ae75243c9f90fb3248f5756d", "status": "HOLD"}
- **Why it matters:** An unapproved or substituted late adjustment cannot affect the ledger.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `18eb5cd71438426413f8da8e7f9181fda96ca79b625413c86ee565539f9f62db`

### Approved synthetic overlay with retry
- **Input:** {"event": {"account": "DG Road Transport Group", "amount_pence": 23456, "effective_on": "2025-12-07", "event_id": "synthetic-q-late", "op": "insert"}}
- **Recorded decision:** PENDING_INDEPENDENT_AUDIT. {"affected_accounts": 1, "request_hash": "0d23a5fce125035d618f7834b5a2d7fa72a9d881ae75243c9f90fb3248f5756d", "status": "PENDING_INDEPENDENT_AUDIT", "version": 2}
- **Why it matters:** One commit only; old report remains exactly reproducible.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `3c3002693c31698c522e0851ebfe26a24a56d0ba6ced5d4dec62215d3f2e5db1`

### Correction reviewed against outdated account head
- **Input:** {"key": "late-stale-01"}
- **Recorded decision:** SUPERSEDED. {"request_hash": "64e4224e764e7dfa82aa27152366af5691e75f53cfbf8fcdfad7efb17c773407", "status": "SUPERSEDED"}
- **Why it matters:** Different knowledge arrived first; approval must be reviewed again.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `c3c13871ad33718c40eca24cfdb03c14b4f54af2179c15fd8c7893cf4e9517b2`

### Late update preserves earlier knowledge
- **Input:** {"event": {"account": "DG Road Transport Group", "amount_pence": 31000, "effective_on": "2025-12-03", "event_id": "synthetic-q-late", "op": "update"}}
- **Recorded decision:** PENDING_INDEPENDENT_AUDIT. {"receipt": {"hash": "511fa5527acf76213275fac9a4ed9e085d48e9a4bb9d5165064c81e8b90bd8c5", "previous": "5bee45f42f2acf449742139ea18f45a60f79a5bc4c8aba7158230da93ab1df23", "reason": "SYNTHETIC_REPLACE"}, "status": "PENDING_INDEPENDENT_AUDIT"}
- **Why it matters:** A correction or void remains linked to its superseded state.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `b468d0a697016baf17eb106a9de43fad38854be3419630409f9cd1fa107036fb`

### Late delete preserves earlier knowledge
- **Input:** {"event": {"event_id": "synthetic-q-late", "op": "delete"}}
- **Recorded decision:** PENDING_INDEPENDENT_AUDIT. {"receipt": {"hash": "ca290ac6fd1d88bba242f439f2a2093870e0209010ea7c45a0baaf57ebba2144", "previous": "511fa5527acf76213275fac9a4ed9e085d48e9a4bb9d5165064c81e8b90bd8c5", "reason": "SYNTHETIC_VOID"}, "status": "PENDING_INDEPENDENT_AUDIT"}
- **Why it matters:** A correction or void remains linked to its superseded state.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `288df3f1eb20bfc5489268fa0ea60e797be3a057ae7d2e036e6231811a33ce8c`

### Dirty account code rejected at release
- **Input:** {"account": "unrecognized"}
- **Recorded decision:** HOLD. {"reason_code": "CLOSED_PERIOD_LATE_ARRIVAL", "request_hash": "025f1f234130d77853fc801ec0b596eccf77706aa172aa5a97716b87cc2b3ef5", "status": "HOLD"}
- **Why it matters:** Failed release leaves no partial row or consumed ledger version.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `0d4e9e536abc320bfcd7f7141d143c5216dc1fb97de958a9015e5040c3e0be78`

### Pending review queue fills
- **Input:** {"pending": 100}
- **Recorded decision:** HOLD. {"reason": "quarantine capacity exhausted", "status": "HOLD"}
- **Why it matters:** A stalled reviewer cannot create an unlimited backlog.
- **Residual risk:** Owner-only review workflow; no real accounting approval or production attestation.
- **Replay source:** `products-stage/datachronos/v3/test_operational_lineage.py`
- **Evidence envelope:** `339977ef12963b5209d7d13a0b0792745b23e4ca9576e281bd303940bc71a444`

## Reproduce

- From `products-stage/datachronos/v3`: `bash test-operational-lineage.sh`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/shared_failure_results.json
- conflicting_evidence: TESTED — controls/injections/shared_failure_results.json
- late_data: TESTED — controls/injections/shared_failure_results.json
- missing_field: TESTED — controls/injections/shared_failure_results.json
- schema_drift: TESTED — controls/injections/shared_failure_results.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
