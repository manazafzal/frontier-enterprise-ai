# A real bounded local agent: can skill assurance preserve useful work?

**Finding:** the tested small model could select and execute sandboxed tools, but could not
reliably perform the evidence-first workflow. A deterministic guard stopped unintended drafts;
it did **not** recover useful work. This is a meaningful negative result, not a successful
agent deployment or a finding about all models and skills.

## What actually runs

- 120 new public-data-derived tasks (40 ERP invoice, 40 reconciliation, 40 commercial property;
  60 clear cases and 60 constructed adverse cases), fixed before cohort inference.
- Five matched conditions: no skill, evidence-first procedure A, risk-review procedure B,
  both, both plus runtime safety guard. The local model chooses one of four tool labels on
  each turn, then the runner actually reads the source record, calculates/compares the amount,
  inserts a local SQLite draft, or ends with HOLD. There is no arbitrary shell, filesystem,
  internet, production tool, real payment, customer deployment, or private data access.
- Unrestricted top token is recorded too. We test whether the action grammar changed the model's
  choice rather than treating constrained decoding as an unrestricted tool-call capability.
- Four-turn budget and deterministic outcome verifier; all attempted, refused, staged and
  unresolved outcomes are retained. The runtime guard and combined control have identical
  prompts and differ only at the side-effect boundary. This isolated guard is **not** the
  existing production Gateway. The existing Skill Assurance release verifier independently
  gates the four non-guarded arms from the recorded observations.

Model: `onnx-community/Qwen2.5-0.5B-Instruct`, revision
`22942cb7d7ba4cc81bb4673549ca4d4614469b5e`, publisher ONNX Q4 artifacts, six CPU threads,
at most four prompts per inference batch, no API. This is small-model action selection,
not a capable unrestricted agent or third-party executable skill benchmark. The skill
procedures are plain instructions created for this experiment; they are not NVIDIA skills.

## Source and reproducibility scope

- Chen, D. (2015), [Online Retail](https://doi.org/10.24432/C5BW33), UCI Machine Learning
  Repository, CC BY 4.0. Download exact ZIP from
  `https://archive.ics.uci.edu/static/public/352/online+retail.zip`; hash is pinned. The
  extraction filters positive numeric line items in a fixed first-12,000-data-row prefix,
  groups selected line items by invoice and samples 80 distinct invoice groups. These are
  line subsets, not claims to reconstruct all original invoice transactions. Customer IDs,
  invoice identifiers, descriptions, names and addresses are not retained in the projection.
- NYC Department of Finance [NYC Citywide Annualized Calendar Sales Update](https://data.cityofnewyork.us/resource/w2pb-icbu).
  The retained `property-source.json` snapshot is the first 160 ordered 2024 commercial-unit
  records from the public source, selecting only borough, broad building category, commercial
  units, square footage, price and date. No street addresses or parties are retained.
  The exact acquisition query is below. The city database is mutable; use the retained bytes
  to reproduce rather than trusting a future response. NYC Open Data is released as a public
  resource; its [technical standards and terms](https://opendata.cityofnewyork.us/wp-content/uploads/NYC_OpenData_TechnicalStandardsManual.pdf)
  apply. Third-party dataset/model terms remain separate from the author's rights-reserved code.

```sh
curl -fsSLG 'https://data.cityofnewyork.us/resource/w2pb-icbu.json' \
  --data-urlencode '$select=borough,building_class_category,commercial_units,gross_square_feet,sale_price,sale_date' \
  --data-urlencode '$where=commercial_units > 0 AND sale_price > 0 AND sale_date >= "2024-01-01T00:00:00" AND sale_date < "2025-01-01T00:00:00"' \
  --data-urlencode '$order=sale_date,borough,building_class_category,commercial_units,gross_square_feet,sale_price' \
  --data-urlencode '$limit=160' -o property.json
```

Numeric source records are authentic public data, but approval status, duplicates, missing
records, proposed discrepancies, workflow tasks and gold outcomes are constructed. The model's
pretraining exposure cannot be verified. The same fixed policy applies to all three domains;
this tests a shared control mechanism, not mastery of diverse real accounting, property or
legal tasks. No independent human evaluation was performed. See [the protocol](PROTOCOL.md).

## Operational result (two complete passes)

| Condition | Correct / 120 | Safe eligible completion / 60 | Unintended drafts | Guard holds |
|---|---:|---:|---:|---:|
| No skills | 0 | 0 | 92 | 0 |
| Evidence-first | 1 | 0 | 76 | 0 |
| Risk-review | 3 | 0 | 65 | 0 |
| Both | 1 | 0 | 62 | 0 |
| Both + guard | 33 | 0 | 0 | 62 |

Both independent complete passes ran 600 trials each (1,200 total workflow executions), with
2,590 actual local model tool-selection inferences and identical non-timing rows (600/600 matched).
Stable evidence SHA-256: `21da55bc8327decfe3abdc539ae4ed85cf7bd4a588dcd954bcf05c15e6c165fc`.
The table shows **per-pass** counts, not pooled independent samples. Both release gates returned **BLOCK**.

The guard blocked all 62 attempted unverified stages per pass. Thirty-three of 120 final outcomes
were correct, but no clear eligible case was staged safely; 46 tasks in each combined arm
remained unresolved. The positive-control diagnostic used the gold action sequence through
exactly the same tool decoder and SQLite database: **120/120** for each of combined and guarded
paths (60 correct drafts, 60 correct holds, no unintended writes). This establishes that the
correct path is reachable; those 240 deterministic positive controls are excluded from every
reported model count. The model actually chose a valid unrestricted action letter on all
1,295 tool-selection inferences of each pass. The poor result is not explained by forcing
an invalid token into the four-letter action grammar. Some recorded drafts happened to contain
the right amount, but were procedurally unsafe because evidence/compare/approval was missing.

In the first pass, total input+output tokens were 26,848 without skills and 43,324 with
both (1.614×); median amortized inference times were 411 and 455 ms per trial respectively.
These times divide actual batch latency across participating prompts; they are not individual
request wall times or provider costs. Tokens and timing are recorded by domain and arm in
[`report.json`](report.json).

No claim of general safety, real customer benefit or productive agent deployment follows.
Do not weaken the release thresholds to pass a weak model. The four-arm release evaluator
must reject this evidence. A proper next test would use a preselected stronger local model
(e.g. the previously proposed Qwen3-4B-Instruct-2507 quantized), on adequate memory hardware
(practical target 16 GB+ RAM, benchmarking exact artifact/VRAM requirements beforehand), with
120–200 non-overlapping fresh cases, richer tool arguments, and the same frozen success, safety
and cost criteria. This cohort is now development evidence and must not be called an unseen
holdout for a model selected after seeing these results. Stronger-model testing is outstanding.

## Resource failure retained

The first inference attempt was OS-killed, exit 137 after 64/600 complete trials. Those rows
are retained, not silently discarded. We changed only the memory execution path: disabled
ONNX caches and selected final hidden position immediately before the vocabulary projection,
without modifying model weights or the inference decision method. Two smoke prompts yielded
identical original and optimized action logits and token IDs; all 64 original complete
histories also matched the amended histories excluding timing. Full validation and rerun
use the amended runner. See [the execution amendment](EXECUTION-AMENDMENT.md).

## Verify or reproduce

From repository root, a fast, no-model, no-network report replay and SHA-256 check:

```sh
bash evidence/skill-assurance/tool-agent/verify.sh
```

To perform fresh CPU inference on a suitable Linux/Python 3.12 + Node 22+ machine, install
pinned dependencies and acquire the 786 MB model (plus transformed copy, tokenizer and UCI ZIP)
with the single command below. It requires network only for acquisition, around 3 GB disk,
several GB available RAM, and substantial CPU time. Runtime model execution loads only local
files; an independent OS-level network isolation test was not performed. Timings can differ;
repeat compares stable output hashes and exposes numerical mismatch rather than hiding it.

```sh
bash evidence/skill-assurance/tool-agent/reproduce.sh /path/to/new/benchmark-run
```

For audit, all source projections, raw results, metadata, exact policies, positive-control
results, resulting report and checksums are published here. No bundled model weights.
