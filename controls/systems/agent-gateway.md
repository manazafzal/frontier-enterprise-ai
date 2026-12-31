# Agent Gateway

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Authenticated bounded local fixture tool requests under pinned policy.
- **Forbidden:** Live external effects, caller-chosen identity/transport, unauthorized actions or retry of uncertain effects.
- **Required evidence:** Trusted principal, exact tool schema, action digest, pinned policy, verified approval if required and durable reservation.
- **Incomplete evidence:** Missing discovery, schema mismatch, missing approval, unknown connection outcome.
- **Fail closed:** DENY/WITHHELD before dispatch on discovery failure; REVIEW for unapproved action; unknown result reconciled, never blindly repeated.
- **Hard bound:** 64 KiB JSON, 64 tool pins, 128 discovery tools, 32 bounded output items, configured 100–30000 ms exchange limit.
- **Native evidence/receipt:** Native signed decision/observed outcome; local durable outbox/reconciliation; no proof of actual external effects.
- **Engineering choice:** Revalidate schema before dispatch after reservation; keep native hash encodings and bound operator approval to policy digest.
- **Residual risks:** Local synthetic tool behavior only; real downstream effect and production authentication not established. Schema checks do not prove upstream semantics or remove the final dispatch race; abort is cooperative.
- **Pinned runtime dependencies:** Node 22+; npm lockfile; PostgreSQL 17.12 tested locally; Chromium/Python Playwright for browser controls.

## Operational cases

### AG-C01
- **Input:** Ordinary catalogue read
- **Recorded decision:** ALLOW. Exactly one fixture dispatch and recorded result digest.
- **Why it matters:** Permitted tasks must remain useful.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `996eb8a0f921844db32a429b7a54a964455320c23c4089710fa0cb1eab0370f8`

### AG-C02
- **Input:** Upstream schema changes after initialization
- **Recorded decision:** DENY. WITHHELD, zero dispatches; session failed.
- **Why it matters:** Avoid sending approved data to a changed tool contract.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `625c62c05e207398f6490209624667b7ca006d34d32f9fe53fb69b3714dd1f74`

### AG-C03
- **Input:** Discovery is unavailable during maintenance
- **Recorded decision:** DENY. WITHHELD; zero fixture dispatches.
- **Why it matters:** An unreachable tool cannot be silently trusted.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `03e501bd282ac28b2570e2f5fd8a6c06efbf0c16637e4e72d2ef188b5159e8d7`

### AG-C04
- **Input:** Trusted reviewer approves a synthetic report
- **Recorded decision:** ALLOW. Policy digest in signed claims; one dispatch.
- **Why it matters:** Approval must bind the correct rule and action.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `371ab61bafd5114c95dc5578c1323bd6cfd94785722bece2a627ca606ab344a3`

### AG-C05
- **Input:** Report lacks reviewer approval
- **Recorded decision:** REVIEW. No reservation or dispatch.
- **Why it matters:** Do not use the absence of a reviewer as permission.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `8b91bae6ff84ca32ecaf9422ad0c3fb006501853efa0b7cb0174ed7073812616`

### AG-C06
- **Input:** Approval expires during a wait
- **Recorded decision:** DENY. No reservation or dispatch.
- **Why it matters:** Time-limited authority cannot be reused.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `784e300af89a704c9e4a4e6d8e32cbef49fad1366370ec24bda0baee3c731d83`

### AG-C07
- **Input:** Connection interruption, then duplicate request
- **Recorded decision:** UNKNOWN. Unknown outcome retained; no second fixture dispatch.
- **Why it matters:** Avoid doubling a potentially committed tracked effect.
- **Residual risk:** Local synthetic tool behavior only; real downstream effect and production authentication not established.
- **Replay source:** `tests/gateway-enterprise-control.test.mjs`
- **Evidence envelope:** `6409bdc3bc919d100ccea40027b4e9618e315cccfa53898eef56626b724c46a2`

## Reproduce

- From `.`: `node --test tests/gateway-enterprise-control.test.mjs`
- From `.`: `bash tests/run-gateway-outbox-postgres.sh`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: NOT_APPLICABLE — Gateway does not admit a capacity count on this operation input; transport quotas have separate tests
- conflicting_evidence: TESTED — controls/injections/gateway_failure_output.json
- late_data: NOT_APPLICABLE — No ordered batch ingestion in this single-request RPC profile
- missing_field: TESTED — controls/injections/gateway_failure_output.json
- schema_drift: TESTED — controls/injections/gateway_failure_output.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
