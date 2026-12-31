# LedgerTrace

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Reconcile local simulated usage and adjustment journals in exact integer cents.
- **Forbidden:** Charge, pay or post any real invoice.
- **Required evidence:** Exact typed event/account envelope, prior receipt hash and monetary invariants.
- **Incomplete evidence:** Malformed derived fields, reference mismatch, noncanonical fields or altered journal.
- **Fail closed:** Verifier returns false, reconciliation REVIEW/BLOCK for invalid evidence.
- **Hard bound:** 1–2,000 events, <=2,000 invoices, IDs <=80 characters, safe integer monetary overflow rejected.
- **Native evidence/receipt:** Typed native unkeyed hash chain; no signature or proof against privileged rewrite.
- **Engineering choice:** Strict receipt schema matches actual canonical hash scope before replay.
- **Residual risks:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Pinned runtime dependencies:** Node 22+ and pinned package-lock.json.

## Operational cases

### strict receipt verifier accepts canonical typed chain
- **Input:** strict receipt verifier accepts canonical typed chain
- **Recorded decision:** VERIFIED. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier accepts canonical typed chain.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `27b33a8d55f7171a0a48fabce346ce2f4e8e927111b64ab7873b3e72f6ef814e`

### strict receipt verifier rejects string-encoded derived usage amount
- **Input:** strict receipt verifier rejects string-encoded derived usage amount
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier rejects string-encoded derived usage amount.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `2772711e3f76b01c45e226395331f934d1f15f1cf6d4debef805adabb9f96b28`

### strict receipt verifier rejects string-encoded adjustment placeholder
- **Input:** strict receipt verifier rejects string-encoded adjustment placeholder
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier rejects string-encoded adjustment placeholder.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `96eee010d9bf338290f0f591ee4283d17ca57427a46b6ec1ae006f5f819b8621`

### strict receipt verifier rejects noncanonical empty reference
- **Input:** strict receipt verifier rejects noncanonical empty reference
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier rejects noncanonical empty reference.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `9229ca057f88dc70fdb69606a969a8d4be2ebb08b5516d1c3c84d71dcb6197bf`

### strict receipt verifier rejects fields outside signed-format scope
- **Input:** strict receipt verifier rejects fields outside signed-format scope
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier rejects fields outside signed-format scope.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `dcfb8039992d1891ed661250784ea9046dc251f52bbd2081a0122c411a7f8f56`

### strict receipt verifier rejects unknown account-envelope fields
- **Input:** strict receipt verifier rejects unknown account-envelope fields
- **Recorded decision:** REJECT. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the LedgerTrace decision boundary: strict receipt verifier rejects unknown account-envelope fields.
- **Residual risk:** Isolated in-memory engine; database migration proposed and not production ledger.
- **Replay source:** `tests/supporting-control-ledgertrace.test.mjs`
- **Evidence envelope:** `67d8d71826ae044d5f1ef41316eba1a6015cd4520db99509f47d8f9652157ba4`

## Reproduce

- From `.`: `node --test --test-reporter=tap tests/supporting-control-ledgertrace.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/supporting-faults.json
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
