# Incident Atlas

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Report incomplete or complete signals and bounded repair candidates for owned isolated synthetic replay or historical notice chronology.
- **Forbidden:** Infer unsupported root cause, recommend real intervention, claim global minimum or production diagnosis.
- **Required evidence:** Complete manifest, consistent HTTP/trace context, identity/parentage/time, known reset and repeated observations.
- **Incomplete evidence:** Missing spans, invalid context, conflicting telemetry, inaccessible collector, insufficient attribution.
- **Fail closed:** REVIEW, explicit missing signals, null incomplete counts and no candidate repair claim.
- **Hard bound:** Bounded repeat groups and finite intervention search; existing declared experiment cap; no automatic repair.
- **Native evidence/receipt:** Deterministic hash-linked native case receipts, explicitly no signature; exact saved output replay.
- **Engineering choice:** Require complete trace evidence before diagnosis, preserving unknown cases instead of conflating them with failures.
- **Residual risks:** Complete visible telemetry may still omit uninstrumented dependencies; no real causality, SLO or independent incident labels.
- **Pinned runtime dependencies:** Python 3.12, pinned OpenTelemetry in v3 requirements.

## Operational cases

### Complete healthy trace
- **Input:** Complete healthy trace; exact frozen input is in the recorded case JSON.
- **Recorded decision:** NO_FAILURE_OBSERVED. {"attribution": null, "candidate_repairs": [], "executions": 3, "group_states": ["SUCCESS"], "missing_signals": [], "reason": null, "status": "NO_FAILURE_OBSERVED"}
- **Why it matters:** Avoid proposing an intervention when no fixture failure is observed.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `1aeb0453b5c38c40991d6f6ac90299cde43f0beef2dba5c020af3e9ce8fec8fe`

### Interrupted downstream telemetry
- **Input:** Interrupted downstream telemetry; exact frozen input is in the recorded case JSON.
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": 3, "group_states": ["REVIEW"], "missing_signals": ["complete_route_and_span_manifest"], "reason": "collector visibility failure", "status": "REVIEW"}
- **Why it matters:** One visible symptom cannot establish a recovery plan.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `1ae1a09bca129fd0094f7815002d716ba0b40ed15a16237f63b69eb32ad0b12d`

### Trace context does not join
- **Input:** Trace context does not join; exact frozen input is in the recorded case JSON.
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": 3, "group_states": ["REVIEW"], "missing_signals": ["valid_trace_identity_parentage_and_time"], "reason": "visibility or baseline reset failure", "status": "REVIEW"}
- **Why it matters:** Wrongly linked spans cannot justify changing another service.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `ac7ca6992e91bdd35e854fd99c3a4a1b5e0e0c15f347c606f0ccd91a6dd35bd3`

### Collector and HTTP disagree
- **Input:** Collector and HTTP disagree; exact frozen input is in the recorded case JSON.
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": 3, "group_states": ["REVIEW"], "missing_signals": ["consistent_http_and_terminal_status"], "reason": "collector visibility failure", "status": "REVIEW"}
- **Why it matters:** A status conflict must be resolved before any intervention.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `d74693556cc2f352e5ab44d496f3ee39a13392aadee7ead81de49eb6f18cb5d3`

### Probe packet unavailable
- **Input:** null
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": 3, "group_states": ["REVIEW"], "missing_signals": ["complete_collector_packet"], "reason": "collector visibility failure", "status": "REVIEW"}
- **Why it matters:** An absent observation is not a service outage.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `4c1367073fc412c1c74594e2c0b3516250035c7e89ec2c774b02663bdbcface2`

### Public notice before attribution
- **Input:** Public notice before attribution; exact frozen input is in the recorded case JSON.
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": null, "group_states": [], "missing_signals": ["explicit_provider_attribution"], "reason": "Correlated symptoms/recovery alone cannot establish a cause.", "status": "REVIEW"}
- **Why it matters:** A later provider statement cannot be used to decide what was known earlier.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `af2c59c3b13f4931ce8412fa6f88e587c4fc9ea4c09745fac32e1b8235bf826f`

### Final public provider report
- **Input:** Final public provider report; exact frozen input is in the recorded case JSON.
- **Recorded decision:** PROVIDER_FINAL_ATTRIBUTION. {"attribution": "SHARED_CONTROL_PLANE", "candidate_repairs": [], "executions": null, "group_states": [], "missing_signals": [], "reason": "Provider reported this broad attribution; independent causation not proven.", "status": "PROVIDER_FINAL_ATTRIBUTION"}
- **Why it matters:** A later provider statement cannot be used to decide what was known earlier.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `3206a32f1015b3ee176b175f4531a11cc215c41cfe43326bb16dc5e51e3af1c4`

### Conflicting provider attribution
- **Input:** Conflicting provider attribution; exact frozen input is in the recorded case JSON.
- **Recorded decision:** REVIEW. {"attribution": null, "candidate_repairs": [], "executions": null, "group_states": [], "missing_signals": ["reconciled_provider_attribution"], "reason": "Conflicting explicit attributions require human review.", "status": "REVIEW"}
- **Why it matters:** A conflict requires qualified review instead of silently selecting one cause.
- **Residual risk:** Complete local telemetry does not establish independent production causation.
- **Replay source:** `products-stage/incident-atlas/v3/tests/test_operational_review_cases.py`
- **Evidence envelope:** `b77fa3e12408ac1b47e8dadf589eabcdf1b0bb47134c6f649579914be7178500`

## Reproduce

- From `products-stage/incident-atlas/v3`: `python3 tests/test_operational_review_cases.py`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — controls/injections/shared_failure_results.json
- conflicting_evidence: TESTED — controls/injections/shared_failure_results.json
- late_data: TESTED — controls/injections/shared_failure_results.json
- missing_field: TESTED — controls/injections/shared_failure_results.json
- schema_drift: TESTED — controls/injections/shared_failure_results.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
