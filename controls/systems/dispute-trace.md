# Dispute Trace

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Determine whether synthetic customer confirmation and lifecycle evidence support a resolution.
- **Forbidden:** Close a real CRM ticket or assert genuine customer agreement.
- **Required evidence:** Canonical chronology, distinct events, supported CRM closure/reopening sequence and actual evidence.
- **Incomplete evidence:** Invalid lifecycle, unexplained confirmation or missing prior open/closure event.
- **Fail closed:** INSUFFICIENT_EVIDENCE/REVIEW for unsupported lifecycle; exact duplicate remains idempotent.
- **Hard bound:** 500 events, 500 kB HTTP, ID length <=64 and 1–168-hour window.
- **Native evidence/receipt:** Case/policy/evidence and packet SHA-256 hashes; unkeyed.
- **Engineering choice:** Model CRM close/reopen as stateful transitions instead of disconnected flags.
- **Residual risks:** Synthetic history; event authenticity and customer intent not proven.
- **Pinned runtime dependencies:** Python 3.12 and local repository requirements; standard-library regression runner.

## Operational cases

### test_exact_duplicate_close_remains_idempotent
- **Input:** exact duplicate close remains idempotent
- **Recorded decision:** IDEMPOTENT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: exact duplicate close remains idempotent.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `6354f67a1876f7a8f83bb1eaa12c5b8ac02301b6b0c09bb0834a21383103a73d`

### test_no_crm_closure_required_for_customer_confirmation
- **Input:** no crm closure required for customer confirmation
- **Recorded decision:** CUSTOMER_CONFIRMED. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: no crm closure required for customer confirmation.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `6a7491d97fa94488b51bf6971e2120a991049cff2eeb01b394787ee1912af480`

### test_reopen_without_prior_close_withholds_even_later_confirmation
- **Input:** reopen without prior close withholds even later confirmation
- **Recorded decision:** INSUFFICIENT_EVIDENCE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: reopen without prior close withholds even later confirmation.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `f1c90650a84ba21a749aec2f246ea1a2e695853f7d6774aeea3650e8c580dbca`

### test_repeated_distinct_closures_withhold
- **Input:** repeated distinct closures withhold
- **Recorded decision:** INSUFFICIENT_EVIDENCE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: repeated distinct closures withhold.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `e9f5755cef0ce29edd3c5c2fa02e59ef905dcc763fb269dddd53ff0bc647e8b1`

### test_repeated_distinct_reopens_withhold
- **Input:** repeated distinct reopens withhold
- **Recorded decision:** INSUFFICIENT_EVIDENCE. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: repeated distinct reopens withhold.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `c86647589a1d2b30d7b445db4f7e73f52c5771e060e75b44be7bc0000e49b58b`

### test_valid_closure_and_reopen_retains_new_confirmation
- **Input:** valid closure and reopen retains new confirmation
- **Recorded decision:** CUSTOMER_CONFIRMED. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the Dispute Trace decision boundary: valid closure and reopen retains new confirmation.
- **Residual risk:** Synthetic history; event authenticity and customer intent not proven.
- **Replay source:** `products-stage/dispute-trace/tests/test_crm_lifecycle.py`
- **Evidence envelope:** `8cde20c90e14ae7528b607088d22488c7ea4df80203e72f6b66e2ccb2ae78257`

## Reproduce

- From `products-stage/dispute-trace`: `python3 -m unittest discover -s tests -p test_crm_lifecycle.py -v`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
