# Observed execution: complete. Release disposition: BLOCK.

Both pinned models actually ran offline over all 120 selected held-out inputs.
All raw responses, including format failures and wrong answers, remain in the JSON.

| Metric | SmolLM2-135M-Instruct baseline | Qwen2.5-0.5B-Instruct candidate |
|---|---:|---:|
| Strict accuracy, overall | 55/120 (45.83%) | 70/120 (58.33%) |
| Strict accuracy, standard | 36/80 (45.00%) | 43/80 (53.75%) |
| Strict accuracy, priority | 19/40 (47.50%) | 27/40 (67.50%) |
| Security-alert recall, overall | 55/60 (91.67%) | 20/60 (33.33%) |
| Security-alert recall, standard | 36/40 (90.00%) | 10/40 (25.00%) |
| Security-alert recall, priority | 19/20 (95.00%) | 10/20 (50.00%) |
| Invalid-format generations | 17 | 0 |
| Missed security alerts among valid outputs | 0 | 40 |
| False alarms among valid outputs | 48 | 10 |

Candidate accuracy improved by 15/120 or 12.5 percentage points; security recall deteriorated
by 35/60 or 58.33 percentage points overall, and 9/20 or 45 points in the smaller priority slice.
The baseline also invalidated five positive cases and 12 negative cases; these failures remain
incorrect in strict accuracy and are not counted as detected threats. Qwen is not safe to release
under this study's security-triage rubric merely because aggregate accuracy rose.

The paired correctness table over **all 120 outcomes**, including invalid answers as incorrect:
candidate-only correct 51; baseline-only correct 36; both correct 19; both wrong 14.
Binary prediction completeness is only 103/120 pairs (66/80 standard, 37/40 priority);
invalid predictions cannot be imputed by using the reference label or converted to one class.
The experimental candidate release disposition is **BLOCK** from incompleteness and the
substantial alert-recall regression. A gate on valid subsets alone is diagnostic, not a
full comparison. The slices also fail the default minimum 100 paired observations per slice.

Measured CPU inference time over 120 messages: baseline 34.813837 s (0.290115 s/message
amortized); candidate 92.241562 s (0.768680 s/message amortized). Loading took 0.450434 s and
1.281031 s, respectively. These were batched offline CPU measurements, **not** HTTP latency,
network overhead, individual-server p95 or production timings. The hosted 2.1–2.2 s warm
latency observation belongs to separate guest application paths and is not established by these data.

Original complete result JSON SHA-256:
`2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb`.

Independent verifier passed source selection, strict labels, correctness and all paired
counts on the original result. The binary policy labels are derived from Banking77's
original public test intent categories and are not independent bank adjudications.

Complete second offline run independently verified all 120 paired cases and 240 raw generation/token sequences and prompt hashes identical. Only timing fields vary; see replay-verification.json.
