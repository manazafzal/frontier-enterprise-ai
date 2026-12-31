# FilingVerifier

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Reconcile comparable public filing facts, periods, units and claims.
- **Forbidden:** Certify issuer statements, financial advice or approve a trade.
- **Required evidence:** Consistent accession-wide filing metadata and exact comparable facts.
- **Incomplete evidence:** Conflicting filing date/form or ambiguous fact lineage.
- **Fail closed:** ABSTAIN with inconsistent accession; REVIEW monetary difference; independent matching accession does not clear overall ambiguity.
- **Hard bound:** 12 GAAP tags, 8 MiB provider fetch cap, 86,400s TTL; output caps 200 facts, 100 conflicts and 150 checks.
- **Native evidence/receipt:** Public SEC source provenance and deterministic output, test artefact checksum; no separate native signed filing receipt. Shared server can issue HMAC input/output/source digests if configured; this local test does not establish persistence.
- **Engineering choice:** Reject all facts from a contradictory accession rather than selectively trusting same accession.
- **Residual risks:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Pinned runtime dependencies:** Node 22+ and pinned package-lock.json.

## Operational cases

### consistent accession-wide metadata allows exact claim match
- **Input:** consistent accession-wide metadata allows exact claim match
- **Recorded decision:** MATCH. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the FilingVerifier decision boundary: consistent accession-wide metadata allows exact claim match.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `392f92d863f0485353f4228d7e94d08ae8d1710d988c3fdb2595108a5d037704`

### same accession conflicting filing date withholds unrelated exact claim
- **Input:** same accession conflicting filing date withholds unrelated exact claim
- **Recorded decision:** ABSTAIN. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the FilingVerifier decision boundary: same accession conflicting filing date withholds unrelated exact claim.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `52aa8bbe2f9dda9f1527b6c106af147b92f21dcf7cbc29c575fa27ddd2de2bfe`

### same accession conflicting form withholds unrelated exact claim
- **Input:** same accession conflicting form withholds unrelated exact claim
- **Recorded decision:** ABSTAIN. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the FilingVerifier decision boundary: same accession conflicting form withholds unrelated exact claim.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `53b14b1d3283efd61c94c6c6d18568e32e29f97607210a31afd391dcdf7aae2e`

### same-tag filing metadata conflict contaminates whole accession
- **Input:** same-tag filing metadata conflict contaminates whole accession
- **Recorded decision:** ABSTAIN. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the FilingVerifier decision boundary: same-tag filing metadata conflict contaminates whole accession.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `2ab10e456c6032d74a554bd28f5c2698eca3c10d9c42b54ea4b5fc47ee7b2789`

### independent valid accession survives inconsistent earlier accession
- **Input:** independent valid accession survives inconsistent earlier accession
- **Recorded decision:** ABSTAIN. The independent claim matches but overall decision remains ABSTAIN due to earlier disputed accession. Recorded assertion PASS.
- **Why it matters:** Exercises the FilingVerifier decision boundary: independent valid accession survives inconsistent earlier accession.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `a5fc74ee3e405b2403744bb0c7b62cddab3d4c1d77f3806419ad6598449be3b4`

### bundled fictional amended filing retains monetary differences, REVIEW
- **Input:** bundled fictional amended filing retains monetary differences, REVIEW
- **Recorded decision:** REVIEW. Recorded assertion PASS; exact fixture and assertion in named test source. This result is not independent human validation.
- **Why it matters:** Exercises the FilingVerifier decision boundary: bundled fictional amended filing retains monetary differences, REVIEW.
- **Residual risk:** Source metadata may still be wrong; no issuer endorsement or forensic accounting certification.
- **Replay source:** `tests/supporting-control-filing.test.mjs`
- **Evidence envelope:** `7d18e28ffb40fe0615d26a35a3b5605e71348cace03d8c7cacf1e4bb60db1fb7`

## Reproduce

- From `.`: `node --test --test-reporter=tap tests/supporting-control-filing.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: NOT_APPLICABLE — Native evaluator iterates available standard facts; provider body byte cap is in separate network adapter (not invoked).
- conflicting_evidence: TESTED — controls/injections/supporting-faults.json
- late_data: TESTED — controls/injections/supporting-faults.json
- missing_field: TESTED — controls/injections/supporting-faults.json
- schema_drift: TESTED — controls/injections/supporting-faults.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
