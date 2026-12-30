# Release Gate: scenario-based review campaign

**Scope:** automated simulated reviewer testing, not actual humans, clients, fresh LLM inference, or clinical/financial
deployment. 1,200 unique synthetic requests through the actual local Release Gate HTTP endpoint; the cases
vary meaningful inputs (cohort sizes, label prevalence, paired model errors, policy, coverage, malformed fields)
rather than merely changing request IDs. They represent 8 operating contexts × 15 workflow families × 10
variants. An expected BLOCK counts as a successful test only when the intended condition is detected.

## Findings
- Initial 1,192 passed and 8 failed. Explicit `mode: null` silently selected paired review and incorrectly
  allowed a release-quality comparison to PASS; now explicit malformed mode is rejected, while an omitted mode
  retains the documented inference behavior. Full rerun 1,200/1,200, including 160 expected release PASS and
  1,040 expected BLOCK. These outcomes are policy experiments, not permission to deploy anything.
- A malformed uploaded file left the prior valid cohort runnable. The browser now clears it as soon as import
  starts, with explicit recovery via valid data or Reset. Added a UTF-8 serialized byte limit check because
  the public API already has a 512 KiB limit, independent of the 10,000 intended-row limit. Both actual browser
  viewports (1440×900 and 390×844) reproduce refusal and recovery; original browser exercises also pass.
- Independent SciPy 1.17.0 recomputed 10,394 Clopper–Pearson lower limits, 2,640 exact McNemar p-values,
  21,120 KL-Chernoff cell endpoints, 5,280 loss endpoints, and 640 Tango endpoints from 320 distinct
  direct constrained multinomial likelihood tables. Zero discrepancies above declared numerical tolerances.
  These derived checks supplement the 1,200 requests; they are not additional user scenarios.

## Real public data, separate from the 1,200 simulated scenarios

- Historical Banking77, author-defined binary security rubric, 120 and 240 distinct prior cases (360 total).
  Replay retains invalid predictions and the documented BASELINE REJECT/relative diagnostic-only decision.
  Historical accuracy rose 55/120→70/120, while caught alerts fell 55/60→20/60. The 240-row replay
  shows 111/240→155/240, alerts 111/120→42/120. No new model calls or independent holdout claim.
- Newly executed local comparison on [UCI Optical Recognition of Handwritten Digits](https://doi.org/10.24432/C50P49),
  CC BY 4.0, original 3,823 training examples and 1,797 test examples from different contributors per
  UCI metadata. Predetermined binary task detects 8 or 9 in a fictional OCR workflow, with two total-ink
  strata fixed from training data. StandardScaler + logistic regression versus RandomForestClassifier,
  with no tuning on test data. Accuracy rose 1,693/1,797 (94.21%) → 1,732/1,797 (96.38%).
  Positive recall fell 297/354 → 293/354. **BLOCK**, despite higher accuracy. Predictions and metadata
  reproduced byte-identically in two offline runs, with no identical feature rows across training/test.
  Writer-cluster identifiers are unavailable; interval assumptions are conditional and may be optimistic.
  This is an existing public benchmark not a prospective customer or field test. No release approval.

## Reproduce

From the repository root, Node 22+ and Python with SciPy/scikit-learn:
```sh
node evidence/release-scenario-campaign/run-scenarios.mjs /tmp/release-campaign
python evidence/release-scenario-campaign/check-numerics.py \
    /tmp/release-campaign/case-results.jsonl /tmp/release-campaign/independent.json
curl --fail --location 'https://archive.ics.uci.edu/static/public/80/optical+recognition+of+handwritten+digits.zip' -o /tmp/optdigits.zip
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python \
    evidence/release-scenario-campaign/real-data/train-ocr.py /tmp/optdigits.zip /tmp/ocr-predictions.json
node evidence/release-scenario-campaign/real-data/replay.mjs /tmp/ocr-predictions.json /tmp/real-replay.json
python tests/release-file-safety-browser.py /path/to/chromium-headless-shell
npm test
```

Protocol and source hashes are pinned. The case generator writes per-request manifests and all evidence JSONL;
full evidence is retained in the campaign archive. Timing and receipt identifiers naturally vary across runs.
The original historical paired engine file remains byte-identical; this campaign is not a replacement for a
prospectively collected evaluation corpus, live model inference, or real user testing.
