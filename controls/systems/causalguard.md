# CausalGuard

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Estimate a bounded observational ATE/DiD only under declared overlap and balance conditions.
- **Forbidden:** Assert identified causal effect absent assumptions or implement policy.
- **Required evidence:** Typed unit rows, bounded finite thresholds and populated overlapping strata.
- **Incomplete evidence:** Nonfinite/out-of-range thresholds, malformed cells or missing unit row.
- **Fail closed:** REFUSE on invalid thresholds, rows, insufficient overlap or failed balance gate.
- **Hard bound:** 10–10,000 units, abs numeric <=1e9, integer minCell 2–5000, propensity (0,.5], balance [0,1].
- **Native evidence/receipt:** Deterministic result and frozen fixture replay; no independently signed causal receipt. Shared server can issue HMAC input/output/source digests if configured; this local test does not establish persistence.
- **Engineering choice:** Validate gate parameters before evaluating estimators, reject invalid inputs explicitly.
- **Residual risks:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Pinned runtime dependencies:** Node 22+ and pinned package-lock.json.

## Operational cases

### predeclared valid thresholds preserve exact 10-unit stratified estimate
- **Input:** predeclared valid thresholds preserve exact 10-unit stratified estimate
- **Recorded decision:** ESTIMATE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: predeclared valid thresholds preserve exact 10-unit stratified estimate.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `e343f701c7eb2bcf5c438ede9f6132eb4ba6fd5ea2419258337f121aface1392`

### NaN/Infinity support threshold never silently disables positivity control
- **Input:** NaN/Infinity support threshold never silently disables positivity control
- **Recorded decision:** REFUSE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: NaN/Infinity support threshold never silently disables positivity control.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `8d445302f912dc1347ae5ec9ef7d2c2a2125733bec5fb187b17023d7aba53fbb`

### fractional/boolean minimum-cell threshold refused
- **Input:** fractional/boolean minimum-cell threshold refused
- **Recorded decision:** REFUSE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: fractional/boolean minimum-cell threshold refused.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `6a2e3b712ac84dffe5fc80dd111490e5aabb37d5d1860398b79303acf8d3c861`

### NaN or out-of-range balance threshold refused instead of admitting unbalanced rows
- **Input:** NaN or out-of-range balance threshold refused instead of admitting unbalanced rows
- **Recorded decision:** REFUSE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: NaN or out-of-range balance threshold refused instead of admitting unbalanced rows.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `31a088375fbb5b4dc55060a1991823944d470d859846939ce2e08605abb97280`

### malformed ATE unit row is structured refusal not TypeError
- **Input:** malformed ATE unit row is structured refusal not TypeError
- **Recorded decision:** REFUSE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: malformed ATE unit row is structured refusal not TypeError.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `538e4f63636dafe04eea989acc846f7f2cade4613822c1bde55f1d17f84a4ec9`

### malformed DiD unit row is structured refusal not TypeError
- **Input:** malformed DiD unit row is structured refusal not TypeError
- **Recorded decision:** REFUSE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the CausalGuard decision boundary: malformed DiD unit row is structured refusal not TypeError.
- **Residual risk:** Unobserved confounding and parallel trends are not established by observed covariates.
- **Replay source:** `tests/supporting-control-causal.test.mjs`
- **Evidence envelope:** `bcdad24d86c2d1043fc0d2a47a190296dcf0bdabdac7f8ebc777481a3b4f403b`

## Reproduce

- From `.`: `node --test --test-reporter=tap tests/supporting-control-causal.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
