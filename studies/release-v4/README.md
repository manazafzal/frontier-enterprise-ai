# Release Gate v4 local remediation (not release-ready)

Historic pinned source: frontier main 37229c25d59163e60ea8d9181f2bf63553e386d7. The existing
reviewer, historical outputs and policies are unmodified. This additive study is local-only.
No model API, Gemini calls, payment, real security incidents, or release authority. The original
test partition has no unused priority rows. No independent adjudicated prospective corpus exists.

## Reproduce

Use Python 3.12 with pinned requirements, Node 24.24.0, and the Banking77 source files at
PolyAI-LDN/task-specific-datasets commit 57ec275d8078af65b7731c2a98be812d844a6d6b.
Public source license is CC BY 4.0. The original kit review scripts are the independent read-only
baseline (inventory, text-baseline, release-feasibility, design-probe). Keep the historic runs intact.

- `python development.py /path/to/train.csv evidence` uses a pinned SHA-256. Historical clusters,
  cross-label and cross-group ambiguous clusters are quarantined. Development and calibration are
  distinct. This is a diagnostic subset only; the similarity cutoff cannot certify semantic independence.
- `python power.py && node power.mjs` generates 150,000 synthetic draws and evaluates sufficient
  counts through the original statistical endpoints, with 15 wrapper parity comparisons. The large
  draw file is regenerable and excluded; its checksum is provided. Planning only conditional on fixed
  balanced stratum assumptions. Power at a realistic prevalence and cluster-aware field inference
  are unresolved.
- `node --test test.mjs` runs design, malformed/duplicate/missing records, prospective reservation,
  positive and harmful synthetic controls and permanently local disabled comparator mock.
- `offline.py` requires a dedicated local environment, exact pinned Qwen2.5-0.5B-Instruct files,
  CPU torch 2.6.0 and Transformers 4.48.3. It applies Linux x86-64 kernel seccomp socket-denial
  before loading, requests local-only files, no telemetry, no remote fallback. Greedy BF16 generation
  in 2 CPU threads, not historical float32. Model weights and prompts derived from public corpus
  are excluded from the source package; no user data or credentials.
- `python routing.py /path/to/raw.jsonl` reports captured development outcomes. Missing outputs
  remain unresolved; complete-arm results must never be claimed for partial runs.

Historical supervised diagnostic reproduced 220/240, 115/120 urgent tags, 15 false alarms;
standard specificity 50/60. This is not equivalent label access to prompted LMs. The old
240 case design has 21 absolute-qualified confusion matrices per arm and 1,960 paired tables
per group. Zero cost passes, best upper bound +0.638857744. Never change the frozen rule to pass.

Stricter development grouping: 466 train, 124 calibration, 98 development pool, 1,043 quarantined,
360 historical. 60 development rows sampled from 60 distinct clusters (15 each group/class);
word classifier 52 correct with all 30 alert-labelled examples caught; char variant 54 with all
30 caught, 6 false alarms. Both confidently misclassify the negated lost-phone example
and the unfamiliar sprinkler request at the frozen calibration operating thresholds. Do not
present accuracy alone. These labels are mapped intent categories, not actual fraud labels.

Optimistic benefit simulation conditional on declared probabilities: 0% at 800 cases/group,
5.51% at 1,600, 97.3% at 4,000; none of 10,000 draws in each null/harm/scarce-group regression/shared
failure condition pass. This is not an unconditional power recommendation or proof of zero error.

G10 remains disabled; no actual external comparison. G11 remains blocked. Do not release.

### Offline transcript accounting

Historical weights: pinned Qwen revision 7ae557604adf67be50417f59c2c2f167def9a775,
five file digests in `evidence/qwen-hashes.txt`. No 4B quality claim.
The real run was split after the first bounded process timed out. The first process
also generated unrelated benign Gateway and fictional Register prompts before
Release rows. The first runner used a main-thread seccomp filter; the resumed
runner applied TSYNC to existing and future threads and independently tested
socket denial from a worker thread. No network namespace was available. Neither
runner contacted a hosted inference API. The source snapshots record this
distinction and prompt hashes permit exact reconstruction without redistributing
the public corpus.

To reconstruct the Release arm:
`python prepare-release.py /tmp/local-prompts.json`,
then `python offline.py /path/to/verified/weights /tmp/local-prompts.json /tmp/local-raw.jsonl`.
A repeat ID explicitly marks the two runs of a single fictional challenge.
For interrupted runs, select only unfinished IDs before resuming, then
`python merge-runs.py first.jsonl second.jsonl merged.jsonl`.
Evaluate with `python routing.py merged.jsonl`,
`python summarize-runtime.py merged.jsonl` and `python risk-coverage.py`.
No public release was performed. A failure to obtain complete evidence, including
independent labels, remains an outstanding issue rather than a pass.

### Completed development comparison

All 60 fresh local terminal responses were captured (9 from the first bounded
main-thread run; 51 from the TSYNC resumed run). Two identical fictional
negation prompts repeated in the resumed run returned B and tokens [33,151645].
This is a single repeated example, not a full per-case reproducibility result.
The resumed process peak RSS was 1,433,676 KiB and model load 681 ms;
warm per-example generation p50 6.17 s, p95 7.94 s, 383.34 s total excluding
load, preparation and the other tasks. The initial process timed out after
its 300-second bound; the 450-second continuation completed with exit 0.
Original runner logs are retained.

| Development arm | Correct | Missed alerts | False alarms | Unresolved |
|---|---:|---:|---:|---:|
| Character classifier | 54/60 | 0 | 6 | 0 |
| Local Qwen 0.5B | 22/60 | 12 | 26 | 0 |
| Uncertainty route (8 calls) | 53/60 | 0 | 7 | 0 |
| Disagreement defer (8 calls) | 52/57 accepted | 0 | 5 | 3 |
| Random route (8 calls) | 48/60 | 3 | 9 | 0 |

Routing is a replay-based ablation over actual local outputs; no integrated
human queue or end-to-end operational latency is measured. Recommend the
classifier over the additional local calls for this narrow development task,
but do not deploy: independent priority data and semantic adjudication remain
missing, and the classifier fails illustrative negation and unfamiliar inputs.
