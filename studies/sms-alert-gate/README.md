# An independent public-data release decision: SMS alert triage

**Release withheld.** A more complex supervised text classifier did not improve alert capture and increased false alarms. Both approaches missed six of 108 labelled spam messages. Half of the eight positives in the short-message slice were missed by each model; the evidence is also too scarce to clear the existing subgroup coverage floor.

This experiment measures a distinct public dataset that does not appear in the previous Banking77 study. It is not a replacement for the historical results, evidence of real fraud detection, or independently adjudicated customer validation. The two arms are offline supervised models, not LLMs.

| Untouched grouped test partition | Word TF-IDF + logistic regression | Word + character TF-IDF + logistic regression |
|---|---:|---:|
| Correct | 1,145/1,193 (95.98%) | 1,132/1,193 (94.89%) |
| Spam caught | 102/108 (94.44%) | 102/108 (94.44%) |
| False alarms | 42/1,085 (3.87%) | 55/1,085 (5.07%) |
| Precision | 102/144 (70.83%) | 102/157 (64.97%) |
| Short-message positives caught | 4/8 | 4/8 |
| Long-message positives caught | 98/100 | 98/100 |

The frozen control returned **BLOCK** (absolute and paired comparison failed; mix/prevalence shift check passed). A default release comparing only accuracy might conceal the missed positives. No thresholds, slicing boundaries or hyperparameters were altered after observing test scores.

## Evidence and reproduction

- [Protocol](protocol.json), recorded before source acquisition in local commit `e592ca620af93c532bf49eaaeeaae2281746db22` (SHA-256 also checked by the program).
- [Grouped partition IDs, thresholds, per-row predictions and margins](predictions.json.gz) (no raw SMS messages), and [actual Release Gate decision](assessment.json).
- 5,574 source rows; 5,096 unique normalized templates; 271 near-duplicate links; 4,928 connected components retained as one representative each. No conflicting-label components. 2,970 train, 765 calibration, 1,193 test. Exact and near-duplicate grouping is label-blind; the predefined quarantine did not exclude any conflicting-label cluster. The clustering uses all unlabelled text for leakage control only, and its vectorizer is discarded before model fitting. Two punctuation-only rows group by their empty normalized template; no invented label or raw-text disclosure.
- Both arms fit exclusively on the train partition. Calibration contained 74 positives; both thresholds catch 71 there (95.95%). Neither model nor threshold is selected from the test partition. The gate checks separate length slices (`<=80` and `>80` normalized characters), accuracy, recall, precision, false alarms, capacity, shift and paired cost/non-inferiority criteria using the unchanged `release-control/v1` policy.
- Direct canonical execution and actual loopback HTTP agreed exactly, and the local unsigned control receipt verified. Decision time is the frozen replay timestamp, not a trusted operational time. The full experiment ran twice; byte-identical prediction JSON SHA-256 `80ee73d28f295eca064505443bdc1cbb5e1845f6475c749ac88fbda6f7264531` on Python 3.12.16 and pinned packages. Receipt `e729f7824497d223cbbb1e03d017037f01fd8f6217998873eb601cb850776a66`. Cross-platform floating point variation is possible; compare row decisions and confusion counts before making precision claims.

Fetch the original ZIP locally, verify its SHA-256, and use Python 3.12 with the existing pinned requirements and Node 22+:

```sh
python -m pip install -r studies/release-v4/requirements.txt
curl --fail --location 'https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip' -o /tmp/sms-source.zip
sha256sum /tmp/sms-source.zip
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python studies/sms-alert-gate/study.py /tmp/sms-source.zip --out /tmp/sms-predictions.json
node studies/sms-alert-gate/review.mjs /tmp/sms-predictions.json
python -m unittest discover -s studies/sms-alert-gate -p 'test_*.py'
(cd studies/sms-alert-gate && sha256sum -c SHA256SUMS)
```

## Scope and residual risk

The source is Almeida, T. & Hidalgo, J. (2011), [SMS Spam Collection](https://doi.org/10.24432/C5CC84), UCI Machine Learning Repository, CC BY 4.0. Derivatives in this directory consist only of source row identifiers, grouped partitions, binary labels, numeric margins/decisions and summary metrics. Original text is not redistributed. The source labels indicate historical SMS spam, not verified fraud. The grouped cutoff reduces leakage but does not guarantee campaign/sender independence or prevent distant paraphrases; no sender IDs or timestamps are supplied. Public corpus exposure outside this repo cannot be ruled out. Any future algorithm tuned on these results needs a fresh holdout. No independent human reviewer, prospective sample from actual operations, externally certified deployment, calibrated population guarantee or actual production access is claimed.
