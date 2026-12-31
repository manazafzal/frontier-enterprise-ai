# LabelForge

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Generate and replay a bounded simulated label/adjudication journal.
- **Forbidden:** Pretend synthetic labels are independent human review or update an external dataset.
- **Required evidence:** Matched typed reviewer events, exact counts, adjudication on disputes and expected chain head.
- **Incomplete evidence:** Missing/duplicate/reordered journal event, changed label or head mismatch.
- **Fail closed:** Quarantine high disagreement; return failed verification for altered/incomplete journal.
- **Hard bound:** 30–500 items, exactly 2–3 journal rows per item; >25% disagreement quarantine.
- **Native evidence/receipt:** Native deterministic unsigned SHA-256 journal and expected head.
- **Engineering choice:** Verify independent replay of complete reviewer and adjudication events.
- **Residual risks:** Synthetic reviewer simulation, not human labels or model certification.
- **Pinned runtime dependencies:** Node 22+ and pinned package-lock.json.

## Operational cases

### unanimous annotators use exactly two records per item; replay verifies
- **Input:** unanimous annotators use exactly two records per item; replay verifies
- **Recorded decision:** VERIFIED. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: unanimous annotators use exactly two records per item; replay verifies.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `655ad6499704c92fac33ab83fc846a277a6073b0594ed37faf84e9372ce57bb5`

### disputed items include exact one adjudication; bounded 0.8 noise is quarantined
- **Input:** disputed items include exact one adjudication; bounded 0.8 noise is quarantined
- **Recorded decision:** QUARANTINE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: disputed items include exact one adjudication; bounded 0.8 noise is quarantined.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `ff8f62aa06d0eaffc970eefecfbcd5923245d74ba11c5cee6e49bb2a6f85ca0f`

### changed reviewer label fails unsigned chain replay against original head
- **Input:** changed reviewer label fails unsigned chain replay against original head
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: changed reviewer label fails unsigned chain replay against original head.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `6121b1ac98ca0aa5337480a16e6e5ba6158293229ac299bc81f8f021c542b077`

### deleted adjudication is not treated as independently resolved item
- **Input:** deleted adjudication is not treated as independently resolved item
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: deleted adjudication is not treated as independently resolved item.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `15a0eec790ca71aed5eca0e83bc30040e26fc703ef46af39e3ef7d79934e5627`

### reordered/duplicate reviewer journal records refused
- **Input:** reordered/duplicate reviewer journal records refused
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: reordered/duplicate reviewer journal records refused.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `7300551e85b20cb1327b21b14652990f2ba9624512767bacd677651fbabdb1b9`

### mismatched head or declared count refuses receipt
- **Input:** mismatched head or declared count refuses receipt
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LabelForge decision boundary: mismatched head or declared count refuses receipt.
- **Residual risk:** Synthetic reviewer simulation, not human labels or model certification.
- **Replay source:** `tests/supporting-control-labelforge.test.mjs`
- **Evidence envelope:** `369ee8e1829bf90e7687d7f1c99fc7a38f303644e171f81d472c2fec442bd37d`

## Reproduce

- From `.`: `node --test --test-reporter=tap tests/supporting-control-labelforge.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
