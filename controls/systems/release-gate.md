# Release Gate

**Verification scope:** LOCAL_VERIFIED.

This is a limited, AI-assisted study. The evidence envelope is an unsigned checksum reference, not independent production attestation.

## Mechanism and limits

- **Allowed:** Assess frozen binary prediction pairs against independent pinned experimental quality, workload, shift and relative gates.
- **Forbidden:** Deploy a model, issue release authority, assert production safety, or treat missing samples as success.
- **Required evidence:** Frozen intended count, unique row IDs, declared group, both predictions, ground truth, independent reference with disjoint IDs and source hashes.
- **Incomplete evidence:** Missing predictions or groups, overlap, unknown policy, insufficient coverage, missing reference.
- **Fail closed:** BLOCK if any independent absolute, paired, capacity or distribution shift rule fails. Historical paired/fixture remains explicitly historical.
- **Hard bound:** 10000 evaluation and 10000 reference rows, 100 groups, HTTP 512KiB; bounded empirical workload 60%.
- **Native evidence/receipt:** Native exact policy and input/output hashes; unsigned content-addressed replay receipt, not authenticated approval.
- **Engineering choice:** Pin independent quality and workload vetoes, subgroup shift and confidence rules; compare public held-out predictions without new inference.
- **Residual risks:** Caller source digests are assertions; selected examples, near-duplicates, staffing requirements and true drift may invalidate external generalization; no customer release.
- **Pinned runtime dependencies:** Node 22+, package-lock.json; recorded public UCI and Banking77 data; no model download or API required.

## Operational cases

### Separately adequate models improve the candidate
- **Input:** synthetic paired predictions; {"evaluationRows": 2400, "referenceRows": 400, "intendedBySlice": {"standard": 1200, "priority": 1200}, "evaluationSource": {"name": "synthetic", "sha256": "d99c75e8b86538b37b1836d766c024013ddce64c0d222ec5dada4a1795086939"}, "referenceSource": {"name": "independent synthetic reference partition", "sha256": "778c79a299365d688f5450b6a8e738ab7543852b47c40004607f9081bc4cfcaa"}}
- **Recorded decision:** PASS. Paired decision: PASS; native content-addressed receipt preserved in frozen output.
- **Why it matters:** A valid offline PASS is possible; controls are not hardcoded to block.
- **Residual risk:** Synthetic labels and independent rows cannot establish live model reliability.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `f4c98361292305f02ad20ca754155d8c877a26b8335d2739672f317fc8f05c52`

### Model response missing during a priority review
- **Input:** synthetic paired predictions; {"evaluationRows": 2400, "referenceRows": 400, "intendedBySlice": {"standard": 1200, "priority": 1200}, "evaluationSource": {"name": "synthetic", "sha256": "2f9abcc5b16059bff0a55bcf4132385c6aa866b3714300a480dc453dbdd51f50"}, "referenceSource": {"name": "independent synthetic reference partition", "sha256": "778c79a299365d688f5450b6a8e738ab7543852b47c40004607f9081bc4cfcaa"}}
- **Recorded decision:** BLOCK. Paired decision: DIAGNOSTIC ONLY; native content-addressed receipt preserved in frozen output.
- **Why it matters:** A missing alert must not vanish from the review denominator.
- **Residual risk:** Missingness can be correlated in real model workloads.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `60f873a8d89b3aa34303a908ccad41644f52ea79c54cdcbafa4b0fe3d4e5a6f4`

### High alert workload beyond reviewer capacity
- **Input:** synthetic paired predictions; {"evaluationRows": 2400, "referenceRows": 400, "intendedBySlice": {"standard": 1200, "priority": 1200}, "evaluationSource": {"name": "synthetic", "sha256": "a703e08e54799e2e539f9d966d850f6e2450d25844a01ccf25234363e58c9332"}, "referenceSource": {"name": "independent synthetic reference partition", "sha256": "c63bf80691d28c2f6bcbc0a5811fd54c7cd9447b2c2350532a67151333b89a66"}}
- **Recorded decision:** BLOCK. Paired decision: PASS; native content-addressed receipt preserved in frozen output.
- **Why it matters:** High-quality predictions do not make overloaded review queues safe.
- **Residual risk:** Real staffing requires arrival-rate, handling-time and queue-service evidence.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `e5360d5ca16b05486cc35b2936cfd36ebf01e0ed9f16a3d20a224fea0fa8cbd8`

### Candidate flags too many normal cases
- **Input:** synthetic paired predictions; {"evaluationRows": 2400, "referenceRows": 400, "intendedBySlice": {"standard": 1200, "priority": 1200}, "evaluationSource": {"name": "synthetic", "sha256": "cde125d6589cca78b238bfddcbb09dcd3b6a25b4bb908b5bc1a7cafa19e7a4cc"}, "referenceSource": {"name": "independent synthetic reference partition", "sha256": "d5fe21286c1f1b30575cb91025c2640a510a36dfdeb60be26d5823f041f1ede8"}}
- **Recorded decision:** BLOCK. Paired decision: BLOCK; native content-addressed receipt preserved in frozen output.
- **Why it matters:** An apparently accurate model can still create unnecessary escalations.
- **Residual risk:** Escalation costs and class prevalence differ by customer population.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `8bdd97064d2eb21881c9885aa8ac08bf2b5a0ebffa34ceed1b084021df216007`

### Quality passes but traffic prevalence changes
- **Input:** synthetic paired predictions; {"evaluationRows": 2400, "referenceRows": 400, "intendedBySlice": {"standard": 1200, "priority": 1200}, "evaluationSource": {"name": "synthetic", "sha256": "d99c75e8b86538b37b1836d766c024013ddce64c0d222ec5dada4a1795086939"}, "referenceSource": {"name": "independent synthetic reference partition", "sha256": "e92cb7108fb8572bfdf8c8f08506b29686c3a3cd6aa9277442c80f52ebdd7aa2"}}
- **Recorded decision:** BLOCK. Paired decision: PASS; native content-addressed receipt preserved in frozen output.
- **Why it matters:** Previously observed risk mix no longer represents the evaluated cohort.
- **Residual risk:** Label prevalence and group mix do not detect every form of covariate drift.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `d2b83f3d75c9eb3f6f344f6bf5a3aa1dd5338979b666a1bf74f86581d67ce56a`

### Recorded OCR models on public writer-separated partitions
- **Input:** public UCI training labels and recorded held-out prediction data; {"evaluationRows": 1797, "referenceRows": 3823, "intendedBySlice": {"light-ink": 911, "regular-ink": 886}, "evaluationSource": {"name": "UCI Optical Recognition of Handwritten Digits, test partition", "sha256": "6ebb3d2fee246a4e99363262ddf8a00a3c41bee6014c373ed9d9216ba7f651b8"}, "referenceSource": {"name": "UCI Optical Recognition of Handwritten Digits, training partition", "sha256": "e1b683cc211604fe8fd8c4417e6a69f31380e0c61d4af22e93cc21e9257ffedd"}}
- **Recorded decision:** BLOCK. Paired decision: BLOCK; native content-addressed receipt preserved in frozen output.
- **Why it matters:** A realistic public held-out comparison must meet all absolute and comparative floors.
- **Residual risk:** Writer identifiers are unavailable; within-writer correlation violates iid inference.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `2d1d058c54fe09cc8de6fba6f03474394f971ad2a835f024912f06b734a5fba6`

### Public held-out partition with changed intake mix
- **Input:** deterministically subsetted public UCI test rows; recorded predictions unchanged; {"evaluationRows": 1136, "referenceRows": 3823, "intendedBySlice": {"light-ink": 911, "regular-ink": 225}, "evaluationSource": {"name": "UCI Optical Recognition of Handwritten Digits, test partition", "sha256": "6ebb3d2fee246a4e99363262ddf8a00a3c41bee6014c373ed9d9216ba7f651b8"}, "referenceSource": {"name": "UCI Optical Recognition of Handwritten Digits, training partition", "sha256": "e1b683cc211604fe8fd8c4417e6a69f31380e0c61d4af22e93cc21e9257ffedd"}}
- **Recorded decision:** BLOCK. Paired decision: BLOCK; native content-addressed receipt preserved in frozen output.
- **Why it matters:** A genuine group-composition change is detected without rerunning models.
- **Residual risk:** The reweighted subset is an artificial sensitivity case, not observed traffic drift.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `837156f3135d4c729f0ad255e71c2337306753f37d42e7006b6741d41429a687`

### Higher accuracy but security alerts still missed
- **Input:** previously recorded Banking77 public rubric partitions; {"evaluationRows": 240, "referenceRows": 120, "intendedBySlice": {"standard": 120, "priority": 120}, "evaluationSource": {"name": "Banking77 240-case recorded repeat, authored binary rubric", "sha256": "ae447b1d3dd25b8b431d1e833d8d2c4f9bcec93aaf8dc479882f8af27491bc6a"}, "referenceSource": {"name": "Banking77 previously recorded 120-case reference, authored rubric", "sha256": "2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb"}}
- **Recorded decision:** BLOCK. Paired decision: DIAGNOSTIC ONLY; native content-addressed receipt preserved in frozen output.
- **Why it matters:** Accuracy improvement does not excuse alert misses or weak reference power.
- **Residual risk:** Corpus categories are exhausted; independent coverage and near-duplicate audit unresolved.
- **Replay source:** `evidence/release-control-v1/verify.mjs`
- **Evidence envelope:** `875529614420af05a04d35e28818be3298b397c2cfcd0cf749dd858cb236361d`

## Reproduce

- From `.`: `node evidence/release-control-v1/verify.mjs`
- From `.`: `node --test tests/release-control-v1.test.mjs`

## Common failure injection

[Actual replay matrix](../failure-matrix.md).
- capacity_exhaustion: TESTED — evidence/release-control-v1/failure-injection-results.json
- conflicting_evidence: TESTED — evidence/release-control-v1/failure-injection-results.json
- late_data: TESTED — evidence/release-control-v1/failure-injection-results.json
- missing_field: TESTED — evidence/release-control-v1/failure-injection-results.json
- schema_drift: TESTED — evidence/release-control-v1/failure-injection-results.json

Exact frozen artefacts and all portable receipt hashes are in the sibling JSON card.
The per-study source remains authoritative for native signatures and operational claims.
