# What does one more alert cost?

A small supervised classifier caught 179 of 180 study-labelled alerts in 360 historical Banking77 messages. **One miss and ten false alarms remain.** At the most selective cutoff that catches all 180 after inspecting the labels, false alarms rise to 12. That number illustrates a trade-off. It cannot be used as a fresh test result.

[Predictions and calibration](result.json) · [Historical replay](replay.json) · [Release assessment](assessment.json) · [Earlier classifier](../release-v4/) · [Capacity experiment](https://github.com/manazafzal/last-review-slot)

| Sample | Correct | Alerts caught | False alarms | Use |
|---|---:|---:|---:|---|
| Development | 58/60 | 30/30 | 2 | Compare with the earlier character model |
| Original historical batch | 116/120 | 59/60 | 3 | Replay only |
| Second historical batch | 233/240 | 120/120 | 7 | Replay only |

The 360 rows are the union of the two historical batches. They exclude the 60 development examples. The original language-model study and this supervised approach have different label access. Their raw scores cannot establish model superiority.

## Reproduce locally

Use Python 3.12 with the [pinned packages](../release-v4/requirements.txt) and Node 22 or later. Save [the original training file](https://github.com/PolyAI-LDN/task-specific-datasets/blob/57ec275d8078af65b7731c2a98be812d844a6d6b/banking_data/train.csv) as train.csv outside the repository. The pipeline checks its digest. No external inference is needed.

```sh
cd studies/alert-triage
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 study.py /path/to/train.csv --out /tmp/alert-study.json
python3 replay.py /path/to/train.csv --out /tmp/alert-history.json
python3 -m unittest discover -s .
node review.mjs
```

The first two commands produce new measurements. Compare them with the saved reports. The tests and reviewer read the saved records. Small floating-point differences can occur across builds. Check the selected arm, row decisions and error counts before comparing cutoffs.

## Evaluation design

- Retain the previous cluster partition and quarantine. Check input hashes, unique development clusters and disjoint normalised texts. Train with 466 messages. Use 124 calibration messages for both model and cutoff selection.
- Fit three text representations, each with logistic regression and a linear SVM. For each candidate take the highest score cutoff catching every calibration alert. Minimise false alarms there. Resolve ties by the declared loop order.
- The selected logistic model combines word unigrams and bigrams with character sequences of three to five characters. Scores are margins. They are not calibrated probabilities.
- Compare the same 60 development examples against the stored character classifier. Four former errors were fixed, none introduced. The paired exact two-sided p-value is 0.125. Six configurations were considered. Independent evidence is still required.
- Use the existing paired reviewer without changing policy. The development comparison is blocked. The earlier 240-row design also had [no feasible cost pass](../release-v4/evidence/feasibility.json). Its historical status is unchanged.
- The conditional bounds in the assessment assume independent Bernoulli observations, without multiple-testing adjustment. Prior exposure and the selected label mix preclude population guarantees. The original rubric mapped intents to alerts. It did not record confirmed fraud.

## Next experiment

The missed historical message asks about police paperwork without mentioning a card. Test a contextual clarification against a single-message classifier. Blind two independent reviewers to predictions and record disagreement. Keep related messages together across time and source, freeze thresholds and costs on development data, and collect untouched evaluation cases. Report unresolved work, delay, false alarms, missed alerts, precision and actual review outcomes by group. A referral alone does not count as a correct resolution.

Source material is PolyAI Banking77, Casanueva et al., 2020, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Derivatives include a binary mapping, group partitions, row identifiers, scores and decision counts. No source message text is redistributed in this study directory.
