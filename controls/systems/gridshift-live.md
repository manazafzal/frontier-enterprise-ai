# GridShift Live

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Evaluate reserve coverage against retained public historical data and bounded separately sourced context.
- **Forbidden:** Issue live grid dispatch or switching actions.
- **Required evidence:** Consistent partition denominators, chronological day evidence, exact misses and consistent holdout MAEs.
- **Incomplete evidence:** Fractional or mismatched denominators, invalid dates or inconsistent daily aggregate.
- **Fail closed:** Reject internally inconsistent archive; retain recorded BLOCK on valid archive.
- **Hard bound:** Frozen 1,464-hour/61-day holdout; weather up to 384h and 24 complete future hours; registry 2,000 rows; 8 MiB provider body.
- **Native evidence/receipt:** Archived input provenance and deterministic replay; no authenticated grid control receipt. Shared server can issue HMAC input/output/source digests if configured; this local test does not establish persistence.
- **Engineering choice:** Reconcile daily and subgroup aggregates before interpreting reserve metrics.
- **Residual risks:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Pinned runtime dependencies:** Node 22+ and pinned package-lock.json.

## Operational cases

### archived aggregate consistency retains original BLOCK, 89 misses and 7 high-demand misses
- **Input:** archived aggregate consistency retains original BLOCK, 89 misses and 7 high-demand misses
- **Recorded decision:** BLOCK. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: archived aggregate consistency retains original BLOCK, 89 misses and 7 high-demand misses.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `077af6551ad361ea87f21b9034fb4b7c6502c9fc5ee062f7bd00907d07388eca`

### reject fractional coverage count rather than silently round
- **Input:** reject fractional coverage count rather than silently round
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject fractional coverage count rather than silently round.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `9036b667a6eaf1886872d46a678961b5332f2311800d4654faaa435d3b4b3e07`

### reject individually plausible but inconsistent partition totals
- **Input:** reject individually plausible but inconsistent partition totals
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject individually plausible but inconsistent partition totals.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `c90ea98f15fcdde93d9d08134f91b51fdc69daa7ed087de29366d3905ae8cac8`

### reject holdout split count inconsistent with actual daily observations
- **Input:** reject holdout split count inconsistent with actual daily observations
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject holdout split count inconsistent with actual daily observations.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `cd6118c734825062837e07d770a85f9cc1feb3c81ef259aba720c74c981d7321`

### reject duplicate/nonchronological daily date
- **Input:** reject duplicate/nonchronological daily date
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject duplicate/nonchronological daily date.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `7340f3165d64cf9228a0d43dcd34fa6e619f90999322fd9c801e8c06685bf8c8`

### reject daily misses that agree locally but contradict total
- **Input:** reject daily misses that agree locally but contradict total
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject daily misses that agree locally but contradict total.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `2351436fe00feebb57bfef1d14ee161c3a90ea849d3e73dd6b2c86ec0a66aa1e`

### reject holdout MAE inconsistent with included day records
- **Input:** reject holdout MAE inconsistent with included day records
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the GridShift Live decision boundary: reject holdout MAE inconsistent with included day records.
- **Residual risk:** Historic sample and weather/context only; no live demand forecast or network operating authority.
- **Replay source:** `tests/supporting-control-gridshift.test.mjs`
- **Evidence envelope:** `0e2a2ba9717bf687aa4859b58e36a234342449dee4dd4f1b58c447bfe4079ebc`

## Reproduce

- From `.`: `node --test --test-reporter=tap tests/supporting-control-gridshift.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
