# RevenueReconcile

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Propose review of exact synthetic invoice/receipt/PO match.
- **Forbidden:** Payment, real posting or approval.
- **Required evidence:** Canonical identifiers, exact two-token reference, integer amounts, complete receipt/PO/invoice evidence.
- **Incomplete evidence:** Malformed/ambiguous IDs or absent supporting document.
- **Fail closed:** HOLD with zero external effects on noncanonical/delimiter-bearing IDs.
- **Hard bound:** At most 12 documents, 40 lines, 64 KiB each, 300kB HTTP, quantity <=1000, amount magnitude <=10m cents and 100,000 solver nodes.
- **Native evidence/receipt:** Source and evidence hashes; bounded output is proposed review only.
- **Engineering choice:** Validate identifiers and exact slash reference framing before matching.
- **Residual risks:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Pinned runtime dependencies:** Python 3.12 and local repository requirements; standard-library regression runner.

## Operational cases

### test_csv_invalid_document_id_rejected_before_matching
- **Input:** csv invalid document id rejected before matching
- **Recorded decision:** HOLD. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: csv invalid document id rejected before matching.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `60c85266729a30382749687741a43d2e5ffa6b2284fbe0c85fef4e08a704fe93`

### test_delimited_reference_must_be_exactly_two_nonempty_tokens
- **Input:** delimited reference must be exactly two nonempty tokens
- **Recorded decision:** HOLD. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: delimited reference must be exactly two nonempty tokens.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `79c6b20ed5f24daac4ef7d8cea36f1bb66abd84c3132b272d9c4345a694b90cc`

### test_document_id_delimiter_rejected
- **Input:** document id delimiter rejected
- **Recorded decision:** HOLD. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: document id delimiter rejected.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `60beaf8f6c3e69b64d6ab5838532b4dae50e22dcb3c3d681c69a3535e4de2ddb`

### test_line_id_delimiter_rejected
- **Input:** line id delimiter rejected
- **Recorded decision:** HOLD. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: line id delimiter rejected.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `016bf126f7a15a69cec902051b4f1e63a26102f2a481b857f4090540dfc43a8f`

### test_noncanonical_whitespace_or_control_id_rejected
- **Input:** noncanonical whitespace or control id rejected
- **Recorded decision:** HOLD. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: noncanonical whitespace or control id rejected.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `c55ebb8036e05e60d26587f31fdbd469e5df8f7dec8c1fa214c21b44618181b0`

### test_positive_exact_json_and_csv_line_references
- **Input:** positive exact json and csv line references
- **Recorded decision:** PROPOSE_REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the RevenueReconcile decision boundary: positive exact json and csv line references.
- **Residual risk:** Prepared synthetic invoice lines, no ERP connector or independent invoice adjudication.
- **Replay source:** `products-stage/revenue-reconcile/tests/test_reference_contract.py`
- **Evidence envelope:** `5d9bb48192ecf1d4af01a86d5c0b358851c9888a7010c0226a015e8a125324dd`

## Reproduce

- From `products-stage/revenue-reconcile`: `python3 -m unittest discover -s tests -p test_reference_contract.py -v`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
