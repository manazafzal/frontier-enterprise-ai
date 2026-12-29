# Release Gate: exact-protocol recovery repeat

**BLOCK — reject the comparator, withhold the candidate.** A real offline model
comparison was originally performed on a frozen 240-example Banking77 cohort.
The original raw file was lost when the temporary scratch checkout disappeared;
its exact gate output survived. This package does **not** claim to restore that
original raw file.

The original frozen inputs, preregistration and three executable source scripts
were recovered byte-for-byte by reproducing them and checking their recorded
pre-run SHA-256 values. An actual repeat on the **identical known 240 cases**
then generated 480 model outputs. This is a reproducibility repeat, **not a new
unseen holdout**. We retained the original gate artifact with its original raw
digest, alongside the newly generated raw outputs and gate.

## Exact outcome

| Arm / slice | Valid / 120 | Recall (all intended positives) | Precision | Specificity |
|---|---:|---:|---:|---:|
| SmolLM2 135M / priority | 104 | 53/60 (88.3%) | 53/104 (51.0%) | 0/60 |
| SmolLM2 135M / standard | 114 | 58/60 (96.7%) | 58/114 (50.9%) | 0/60 |
| Qwen2.5 0.5B / priority | 120 | 27/60 (45.0%) | 27/30 (90.0%) | 57/60 (95.0%) |
| Qwen2.5 0.5B / standard | 120 | 15/60 (25.0%) | 15/19 (78.9%) | 56/60 (93.3%) |

Baseline: **all 218 valid outputs were escalate**, 22 invalid. Candidate: all
240 valid, 78/120 intended security alerts missed. Neither meets the frozen
absolute thresholds. There were 218 complete prediction pairs; the actual
paired gate blocks both slices. Complete-pair result is diagnostic only.

The repeated gate is **deep-equal to the retained original gate in every field
except the raw-results SHA**, which necessarily identifies a different file. That
includes exact counts, incomplete IDs, confidence intervals, paired diagnostic
and final decision. Both per-arm checkpoints exactly match the repeated raw
record (240/240 each).

## What was recovered, what changed

- Original preregistration SHA:
  `72022045f190ddbc3bf94267aa446c2b85716024897ab5a56181490d94420332`.
- Original frozen input SHA:
  `4a4866f2202433eccdaa60f2ee1242bf41b9c711f9e1395253028af7dce97d01`.
- Original frozen three-source deterministic archive:
  `a90323b76c58c10bf97724c4ac27dc1495a62740200d22dd267dd7f5184e91aa`.
- Original raw SHA (recorded, **raw missing**):
  `2453cf06c76a891de1b93bf704380408d6947380a1689a27b4e3f309d4b409f8`.
- Retained original gate SHA:
  `5d80c87594dab45691d139a779526337f74c564ca1dfe6a9f3991e63fe3856d5`.
- New repeat raw SHA:
  `ae447b1d3dd25b8b431d1e833d8d2c4f9bcec93aaf8dc479882f8af27491bc6a`.
- New repeat gate SHA:
  `74ec879f09f710eb9559df38b9687c2415698c9b9effa501969982a7374c29b9`.

Both model revisions, full file hashes, historical runner, frozen statistical
thresholds, original prompts, CPU float32 eager greedy inference, seed and batch
size remained unchanged. During the repeat, memory pressure killed the process
after the baseline checkpoint and again before the candidate's first batch.
The baseline was not rerun. Only generated model/runtime caches were relocated
from RAM-backed storage to disk after full byte verification, and the candidate
was completed in a separate network-isolated process using the original
inference function. The interruption and split-process scope are disclosed in
`resume-protocol.json`, `memory-recovery.json` and the archived continuation
script. Actual repeated outputs and both checkpoints are attached; model weights,
runtime libraries and temporary execution logs are not included.

## Reproduce the repeated score, without inference

From repository root:

```sh
sha256sum -c evidence/fresh-release-gate-repeat/ARTIFACTS.sha256
node --test tests/evaldiff-recovery-repeat.test.mjs
```

The test extracts the exact allowlisted frozen scripts, verifies preregistered
script and data digests, parses the source, verifies the original and repeat
gate relationship, and reruns the actual scorer against the unchanged canonical
EvalDiff engine. No Python ML dependencies, model downloads or network access
are required to replay the score. To repeat inference separately, use the
original recovered `run.py` and the previously pinned model files, dataset and
runtime documented in the historical benchmark. Any future run is a separate
reproduction of known cases, not a new validation.

Banking77 is a retrospective public intent dataset; these balanced binary
research labels are authored mappings, not independent bank adjudication.
Possible training contamination and population representativeness are unknown.
No production or customer deployment claim follows.
