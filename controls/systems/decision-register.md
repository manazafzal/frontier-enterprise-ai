# Decision Register

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Classify fictional scope and stage a versioned disclosure review; record roles, evidence and approval.
- **Forbidden:** Actual legal determination, real tenant selection, independent review claims or external effects.
- **Required evidence:** Six declarations, two conditional scope/category requirements, independent simulated role review, pinned versions and queue observation.
- **Incomplete evidence:** Unknown material fact, missing categories, author-only or unknown reviewer occupancy.
- **Fail closed:** HOLD until all evidence and independent role review; input version change invalidates approval and reopens.
- **Hard bound:** Four active IN_REVIEW per workspace, 50 records, 100 events; transactional admission.
- **Native evidence/receipt:** Native exact unkeyed SHA-256 event chain; separate public read-only checksum envelope, not signatures/real approval.
- **Engineering choice:** Bind review to material input and policy digest; track deterministic checklist completeness, not confidence score.
- **Residual risks:** Fictional input and reviewer aliases; semantic entailment and reviewer availability are not independently established. Queue cap is not staffing SLA; public path remains HOLD.
- **Pinned runtime dependencies:** Node 22+ npm pinned dependencies, local PostgreSQL 17.12 verified; rendered browser pending.

## Operational cases

### A company-only declaration masks an unknown material impact
- **Input:** A company-only declaration masks an unknown material impact; frozen case unknown-despite-negative
- **Recorded decision:** HOLD. Final state HOLD; chain verified=True; final native head b600db61f249d0b279fc12b2c65998aff7def0666dfdc95f93bc17b6a5593c99.
- **Why it matters:** A negative declaration must not waive another unresolved criterion.
- **Residual risk:** Fictional declarations do not prove whether real personal information was used.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `935bc49023a7e342ba12450309a551ae739883cb21a59809bd12ee0f00dd15c5`

### A company lease now includes personal guarantor information
- **Input:** A company lease now includes personal guarantor information; frozen case changed-personal-information
- **Recorded decision:** HOLD. Final state HOLD; chain verified=True; final native head 2090621ce93d09d91deb92ad7723bb21b08aee74df07a5d62ec254af7e5556d5.
- **Why it matters:** A policy statement cannot invent categories of newly introduced personal information.
- **Residual risk:** Correct categories require a real organisation's reviewed data inventory.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `05e4cac0c7875f84b3784e154786d7687bed4e9eea9eee4d24dbb94da7c2a9af`

### The author is the only configured reviewer
- **Input:** The author is the only configured reviewer; frozen case no-reviewer
- **Recorded decision:** HOLD. Final state HOLD; chain verified=True; final native head 03c0efebfa6aed452e3356bb9442e59c00d613631dc729f8474334400ab2645b.
- **Why it matters:** A dual-role author cannot substitute for a separate actor.
- **Residual risk:** Configured fictional reviewer aliases are not actual independent human reviewers.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `7f424e21a937754b1b3359e9b7f6c84859ff2dec51b51f08febb12dcb4ad875d`

### The fictional review queue is full
- **Input:** The fictional review queue is full; frozen case queue-exhaustion
- **Recorded decision:** HOLD. Final state IN_REVIEW; chain verified=True; final native head da302436460c8d685fa90ec8db78034fa4689fe54e9ce99f3847a2deea1f3d04.
- **Why it matters:** A new job must wait and can retry only after an existing job releases admission capacity.
- **Residual risk:** The four-record limit is a queue cap, not a measured staffing service rate.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `e2da1c7041707c77e6b0f185035357a46701086ce14269bcb793e9c4660d423f`

### A vendor version changes after separate simulated approval
- **Input:** A vendor version changes after separate simulated approval; frozen case policy-change
- **Recorded decision:** HOLD. Final state DRAFT; chain verified=True; final native head bb76404b1b86ad78ba372b926f05ca9f57a2033c4a6372234d669a0184ecc998.
- **Why it matters:** Approval of one vendor snapshot must not authorize its successor.
- **Residual risk:** A vendor label is a fictional version marker, not a live vendor attestation.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `afb5508f111fcc79228f06d03955ade2af4e8d56764ec608e5bbabf59092794b`

### A complete fictional scope receives independent role approval
- **Input:** A complete fictional scope receives independent role approval; frozen case completed-disclosure-review
- **Recorded decision:** DISCLOSURE_REVIEW. Final state PUBLISHED; chain verified=True; final native head ad7e7eb2101015739d25efb42e7ab024a25c404275331c8c37f5147891c94dea.
- **Why it matters:** The audit shows why a local conditional outcome was recorded, rather than merely assuming approval.
- **Residual risk:** The simulated approval does not constitute qualified review or legal certification.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `657ed6742fa493d44dc194d380c1e395986dd3e87252253f21add133c30b4a5b`

### The scheduler cannot establish reviewer queue occupancy
- **Input:** The scheduler cannot establish reviewer queue occupancy; frozen case capacity-observation-unknown
- **Recorded decision:** HOLD. Final state HOLD; chain verified=True; final native head 258424b24f0927d58d4b831dfa6197ce0b0ec0fcfcd3358ba7825b63f1aaf9d8.
- **Why it matters:** Missing resource information must not silently become available capacity.
- **Residual risk:** This pure boundary control differs from database unavailability, which the live local HTTP service reports as 503.
- **Replay source:** `scripts/decision-register-control-evidence.mjs`
- **Evidence envelope:** `0209532ec63f795ed30a2ece9840738f4393a895cf5d6813710bb50caeca0b6a`

## Reproduce

- From `.`: `node scripts/decision-register-control-evidence.mjs --verify`
- From `.`: `bash tests/run-decision-register-postgres.sh`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/decision-register-failure-results.json
- conflicting_evidence: TESTED — controls/injections/decision-register-failure-results.json
- late_data: TESTED — controls/injections/decision-register-failure-results.json
- missing_field: TESTED — controls/injections/decision-register-failure-results.json
- schema_drift: TESTED — controls/injections/decision-register-failure-results.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
