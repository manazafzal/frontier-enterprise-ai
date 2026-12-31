# ContractOps

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Resolve fictional contract clauses and renewal notice windows after a valid principal scope check.
- **Forbidden:** Real contractual advice or release of restricted sources.
- **Required evidence:** Explicit valid tenant/principal groups and exact positive authorization epoch, matched dated source evidence.
- **Incomplete evidence:** Malformed or missing explicit principal, inaccessible source or incomplete evidence.
- **Fail closed:** REVIEW with empty fields, citations, graph, rank results and deltas; no default inheritance for explicit bad identity.
- **Hard bound:** 256-byte HTTP body; fixed 29 source documents, 14 contracts; supported renewal notice 1–365 days.
- **Native evidence/receipt:** Source digests and manifest; output test evidence checks references but no independent reviewer signature.
- **Engineering choice:** Validate both explicit current/prior search principals before retrieval/ranking.
- **Residual risks:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Pinned runtime dependencies:** Python 3.12 and local repository requirements; standard-library regression runner.

## Operational cases

### test_delta_with_missing_authorization_is_empty_review
- **Input:** delta with missing authorization is empty review
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: delta with missing authorization is empty review.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `49f44f75f1183e5978e85837212c10d9e3747f44550e861cdeae4c0f274fadd1`

### test_explicit_empty_cannot_inherit_default_fixture_principal
- **Input:** explicit empty cannot inherit default fixture principal
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: explicit empty cannot inherit default fixture principal.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `81257bcdb7e28207c6335d37d59aca677bee6cf1d2d0f39d3124601b48aabca9`

### test_explicit_malformed_current_principal_never_releases_source
- **Input:** explicit malformed current principal never releases source
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: explicit malformed current principal never releases source.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `72dab6c6533e4cee458307a0c5d612cafcb3ddeea6c3ce582b2f7f420a46b3fd`

### test_omitted_fixture_principal_and_explicit_valid_identical
- **Input:** omitted fixture principal and explicit valid identical
- **Recorded decision:** MONITOR. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: omitted fixture principal and explicit valid identical.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `46090d3b07bef0702f43098bf4ad93974b2451c1dc9a1efdd62edc3af62ec2f7`

### test_principal_groups_require_unambiguous_sequence
- **Input:** principal groups require unambiguous sequence
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: principal groups require unambiguous sequence.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `42bb12887f1369a97e0d9200393e540784575dd2974e5b0e76fa45e3c87fee4e`

### test_principal_requires_exact_positive_integer_epoch
- **Input:** principal requires exact positive integer epoch
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the ContractOps decision boundary: principal requires exact positive integer epoch.
- **Residual risk:** Fictional role identities and registry; no authenticated customer tenancy or legal advice.
- **Replay source:** `products-stage/contractops/tests/test_principal_contract.py`
- **Evidence envelope:** `062b6ea4d637179edc515553309e5ff814c54b2f707cec4051bf3c9031f627b4`

## Reproduce

- From `products-stage/contractops`: `python3 -m unittest discover -s tests -p test_principal_contract.py -v`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: NOT_APPLICABLE — Native solve accepts scalar scope; byte cap applies at separate local HTTP wrapper.
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: NOT_APPLICABLE — Native API has fixed registered history, no caller-supplied sequence.
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
