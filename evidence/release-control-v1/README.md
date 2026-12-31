# Release Gate: pinned control review

**Problem.** A model may look more accurate overall while missing critical alerts, swamping
reviewers, or encountering a different population. Treat each risk as an independent veto.
The control only assesses frozen paired predictions; it never runs a model, changes a policy,
or approves a production release. The public/demo reviewer is explicitly unauthenticated.

## Evidence and decision boundary

Use the existing API `POST /api/frontier/v1/run/evaldiff` with `mode: "controlled"` and
`policyVersion: "release-control/v1"`. Freeze the ISO UTC decision timestamp, required slices,
intended counts, binary truth, both predictions (null means missing), separate reference rows,
and SHA-256 source identifiers. The engine verifies row shape, exact intended counts, unique
IDs, declared groups, and distinct IDs across reference and evaluation partitions. The source
digests are **caller assertions** unless the accompanying raw sources are independently checked.
The UCI regeneration helper verifies raw source hashes; the local replayer verifies frozen
transformed reference/recorded test input hashes.

The *decision plane* pins the following criteria for baseline and candidate, per slice **and**
overall. All must pass. The *evidence plane* retains the policy, input and output digests plus
independent reference rows. The *execution plane* has no action beyond offline computation.

| Independent requirement | Pinned experimental threshold |
|---|---|
| Accuracy | ≥90% and one-sided exact lower confidence limit ≥85% |
| Alert capture | ≥95% and exact lower ≥85% |
| Positive prediction precision | ≥85% and exact lower ≥75% |
| False-alarm rate | ≤15% and exact upper ≤25% |
| Review capacity | ≤60% of intended items would be escalated; missing predictions count against capacity |
| Absolute evidence | ≥100 rows, ≥20 positives, ≥20 negatives per group and both predicted labels |
| Paired relative gate | Frozen EvalDiff Tango paired score and paired loss; margins 10 pp, false-negative cost 10, false-positive cost 1, maximum loss increase zero |
| Observed distribution shift | Total variation of slice mix ≤0.10 and absolute within-slice positive-share shift ≤0.10 |
| Reference coverage | ≥100 reference rows, ≥20 positives and ≥20 negatives in every group |

For quality confidence bounds, the family alpha is 0.05 divided by two arms, all group and overall
checks, and four endpoints. The workload/shift limits are deterministic empirical constraints,
not confidence limits. The prior paired gate remains byte-identical with its own documented
multiplicity correction. A candidate must pass both controls. Invalid setup, missing predictions,
unknown policy version, overlapping IDs, inadequate evidence, excess review workload, shift,
or any control failure returns **BLOCK**. No fallback can silently loosen the policy. Input
partitions are capped at 10,000 rows each and 100 groups; HTTP requests at 512 KiB. Cases below
are under the HTTP limit.

The original `fixture` and `paired` routes are retained as historical research review modes.
Their result semantics and fixtures are unchanged, not retrospectively recast as the new policy.
The UI labels those modes as historical and offers the stronger controlled envelope. Its exact
policy fields are in [results.json](results.json); original relative settings are in historical
`pairedDiagnostic.policy`, and absolute thresholds in `absolutePolicy`, for evaluated reviews.

## Named operational cases

All eight cases are generated from [cases.mjs](cases.mjs) and actually served through the
canonical loopback HTTP reviewer. The first five are deliberately constructed prediction tables,
not trained models. Cases 6–8 use public data and **previously recorded** predictions, not new
inference. The result file contains every group, exact gate decision, policy and receipt.

| Case | Observed outcome | Why it matters |
|---|---|---|
| 01 Healthy improvement | PASS — 2,400 synthetic pairs, control/relative/shift pass | Constructive positive control: the gate can pass, not hardcoded prohibition |
| 02 Missing priority response | BLOCK — no complete prediction, 1 invalid priority positive | A missing alert cannot disappear from denominators |
| 03 Reviewer capacity | BLOCK — both models otherwise adequate, 75% candidate review fraction versus 60% cap | Prediction quality does not create reviewer supply |
| 04 False-alarm surge | BLOCK — candidate accuracy still passes; false-alarm and precision veto | Avoid unnecessary escalations even if accuracy is acceptable |
| 05 Quality with prevalence shift | BLOCK — all model quality and paired controls pass, 25 pp positive-share change | Explicit input-mix drift veto, isolated from model quality |
| 06 Original UCI held-out split | BLOCK — 3,823 reference rows, 1,797 recorded test rows; mix TV ≈0.0123 passes, quality and paired evidence fail | Writer-separated public data is not automatically safe |
| 07 Changed UCI intake mix | BLOCK — recorded predictions unchanged, deterministically subsetted; mix TV ≈0.3073 | Concrete group-composition shift on public data, not observed field traffic |
| 08 Banking77 recorded repeat | BLOCK — accuracy 111/240→155/240, alerts caught 111/120→42/120; weak comparator and inadequate historical reference | Accuracy gain cannot excuse lost alerts or weak evidence |

For original Banking77 120-case comparison: 55/120→70/120 accuracy and 55/60→20/60
alerts captured were previously recorded, including invalid baseline responses and one-answer
collapse. That result remains separately archived under `../phase4/model-benchmark/`.

## Reproduce, verify and interpret receipts

Node 22+ with the repository's exact npm lockfile (verified here on Node 24.24.0):

```sh
npm ci
node --test tests/release-control-v1.test.mjs
node evidence/release-control-v1/verify.mjs
(cd evidence/release-control-v1 && sha256sum -c SHA256SUMS)
```

The replayer starts the actual loopback server, compares its output with direct module
execution, verifies the result/receipt digest, and compares against all eight frozen records.
It needs no network provider, database, model or credentials. No prior evidence is overwritten.
Use `verifyControlReceipt(result, input)` to detect a changed frozen request, policy,
output, or receipt. This is an **unsigned content-addressed replay receipt**, not a signature;
anyone can calculate a new hash over modified data. The archived expected hash anchors the
comparison. The existing outer runtime receipt separately identifies the actual HTTP call,
and its signing/persistence fields are not claimed by this offline replayer. The inner
timestamp is an explicit input replay time, not independently authenticated.

To regenerate the reference partition from original UCI sources (Alpaydin & Kaynak, 1998,
[UCI Optical Recognition of Handwritten Digits](https://doi.org/10.24432/C50P49),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), obtain
`https://archive.ics.uci.edu/static/public/80/optical+recognition+of+handwritten+digits.zip`
and run:

```sh
python evidence/release-control-v1/reference-partition.py optdigits.zip /tmp/uci-reference.json.gz
python - <<'PY'
import gzip
from pathlib import Path
assert gzip.decompress(Path('/tmp/uci-reference.json.gz').read_bytes()) == gzip.decompress(
  Path('evidence/release-control-v1/uci-reference.json.gz').read_bytes())
PY
```

Only derived row IDs, labels and light/regular ink group are stored. The split median (314)
is derived solely from training features. Existing test outputs are from the recorded
logistic regression and random forest experiment. Reweighting discards rows, never fabricates
predictions or creates duplicate IDs. The Banking77 reference and evaluation are both
previously recorded corpus partitions, and IDs are disjoint; similar text may still overlap.

## Residual risk and engineering decisions

Even if all tests pass, caller data authenticity, semantic label evidence, true independence,
production traffic prevalence, staffing service rates and actual customer SLA remain unproved.
Observed mix and prevalence do not detect all feature or concept drift. Writer-level clustering
and repeated model sampling undermine confidence coverage; thresholds are illustrative
research decisions rather than independently validated business tolerances. The reference is
not an immutable server-owned dataset registry, and a user could submit selected observations or
change the declared source digests; no authorisation or authenticated identity is represented by
a local PASS. A trusted signed policy publisher, authenticated dataset intake, adjudicated
prospective holdout, real capacity measurements and a durable trusted receipt store remain
requirements for production. This scope deliberately avoids live release side effects.
