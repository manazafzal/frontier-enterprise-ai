# Release Gate — simulated model-risk analyst review

**Scope:** independent local research workflow. It consumes already recorded paired predictions,
not models, and makes no change to a deployment. The analyst walkthrough below is an automated
simulated review; it is not a customer or human-user review.

## Run
From the canonical checkout after applying this patch, Node 22+:
```sh
npm ci
npm start
# Open http://127.0.0.1:8787/frontier/?app=evaldiff
node --test tests/release-gate-review.test.mjs
```

1. Start with the bundled synthetic fixture. It is not a real model benchmark.
2. For personal research data, choose the custom template or load a local JSON file that contains
   already recorded model outputs (no model calls are performed). Edit the advanced JSON before
   submitting. The four-row template intentionally fails evidence requirements.
3. Declare the intended number of cases separately for each required slice **before** evaluation.
   For each unique ID provide slice, reference truth, baseline prediction and candidate prediction.
   Use `0` and `1`; represent invalid model predictions explicitly as `null`, never silently omit them.
   This demonstration uses 1 as the positive/security-review class.
4. Review the **absolute**, **relative** and **coverage** results separately. A relative improvement
   is not a deployable model. Both models must be independently usable. The absolute experimental
   thresholds are fixed: recall ≥95% (exact one-sided lower ≥85%), precision and specificity ≥85%
   (lower ≥75%), both labels and all intended predictions present. Each required slice is checked,
   with Bonferroni across both models, all declared groups and three metrics. The paired engine
   remains the original byte-identical EvalDiff implementation.
5. Export the execution JSON and review denominators, reasons and configured paired policy.
   This is an offline research decision, not production deployment authority.

### Example input shape
```json
{
  "mode": "paired",
  "expectedPairsBySlice": {"standard": 1, "priority": 1},
  "rows": [
    {"id":"s-01","slice":"standard","truth":1,"baseline":1,"candidate":1},
    {"id":"p-01","slice":"priority","truth":0,"baseline":0,"candidate":null}
  ]
}
```
This two-row input is a schema example only; it must BLOCK. Actual evaluations require the
prespecified minimum counts and sufficient reference-class representation. The wrapper accepts
at most 10,000 intended cases, and the public HTTP endpoint separately limits the UTF-8 JSON
request to 512 KiB. Imports and pasted requests exceeding this limit are refused before submission.
A failed import clears the prior runnable cohort; choose a valid file or reset explicitly. It rejects malformed settings, unknown keys, duplicate IDs,
undeclared slices and missing/excess case counts. Missing output as null reduces completeness and
cannot be treated as a routine prediction.

Paired research policy may be supplied as `policy` with the explicitly recognized keys
`requiredSlices`, `minSliceN`, `minPositiveN`, `margin`, `recallMargin`, `alpha`,
`maxCostIncrease`, `falseNegativeCost`, `falsePositiveCost`. Thresholds are research defaults,
not legal or operational requirements. Predeclare criteria; never tune them on holdout results.

## Reviewer verification

- An 8,000-row deterministic test with baseline 20% and candidate 40% quality formerly passed
  the relative paired test; this workflow BLOCKS both models on absolute requirements.
- A strong, synthetic 95% versus 100% paired comparison passes the fixed offline gate only.
- Case counts, duplicates, misspelled policy keys, invalid typed outputs, one-answer models,
  missing predictions, single-class references and no valid pairs are explicitly blocked.
- Exact confidence-bound edge tests and original paired scorer hash are checked.
- Local Chromium review at 1440×900 and 390×844 exercised fixture, custom template, explicit
  invalid prediction, missing-count file import and policy typo. The browser test used the
  actual wrapper engine through a disposable local API harness and canonical loopback server; no hosted receipt/persistence
  or external application was simulated as successful.

The historical 120-case result and previously executed 240-case fresh release decision remain
separate evidence. The [240-case exact-protocol repeat](../evidence/fresh-release-gate-repeat/README.md) reproduces the retained original BLOCK gate; the all-escalate baseline and low-recall
candidate were not established usable. No previous experiment is reinterpreted as a model pass.

## Versioned enterprise-control review

The stronger `mode: "controlled"` path now additionally requires a reference partition and
pins the complete policy, independent quality/false-alarm/capacity gates, per-slice shift and
a deterministic request/result/receipt digest. Select **Use pinned control template** in the
same reviewer workbench. Original paired/fixture mode is a historical comparison rather
than an assertion that those stronger gates passed. Eight named cases, public reference
partitions, exact reproduction commands and residual risks are recorded in the
[Release Control verification pack](../evidence/release-control-v1/README.md).
