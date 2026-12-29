# Credibility rectification: two independent recorded experiments

## Release Gate — **BLOCK**; neither model is established usable

The original retrospective experiment selected 120 public Banking77 held-out intent examples,
balanced 60 security-triage positives (A, escalate) and 60 routine-support negatives (B). This is an
authored binary rubric, not a bank's adjudications or the original Banking77 task. The two actual
offline models were SmolLM2-135M-Instruct and Qwen2.5-0.5B-Instruct. We retained the original prompts,
raw outputs, token IDs, failures, and Phase 4 result/gate records byte-for-byte. This reassessment
does not execute models again, tune models, or demonstrate production performance.

| Observed outcome (all 120 intended unless specified) | SmolLM2 baseline | Qwen candidate |
|---|---:|---:|
| Exact valid A/B classifications | 103/120 | 120/120 |
| Invalid generations | 17 | 0 |
| Valid A/escalate responses | 103 | 30 |
| Valid B/routine responses | 0 | 90 |
| Valid true positives / false positives | 55 / 48 | 20 / 10 |
| Valid false negatives / true negatives | 0 / 0 | 40 / 50 |
| Invalid positive / invalid negative | 5 / 12 | 0 / 0 |
| Strict accuracy (invalid = wrong) | 55/120 (45.83%) | 70/120 (58.33%) |
| Security recall (all 60 intended positive cases) | 55/60 (91.67%) | 20/60 (33.33%) |
| Valid escalation precision (among A classifications) | 55/103 (53.40%) | 20/30 (66.67%) |
| Specificity (all 60 intended routine negative cases) | 0/60 (0%) | 50/60 (83.33%) |

The baseline answered **A on all 103 valid outputs**, not because it distinguished security messages
from routine support. Its 55/60 recall is therefore misleading if presented in isolation: valid-case
recall was 55/55, but 48 routine cases were unnecessarily escalated, 12 were invalid and zero were
correctly recognized as routine. Its other five invalid cases were security positives. The candidate
used both labels but missed 40 of 60 security-positive cases. Accuracy improved 12.5 points while
intended positive recall declined 58.33 points, and the new comparison still fails.

**Both arms are unsuitable for release in this study.** The baseline is rejected as a meaningful
release comparator; candidate release remains withheld. A better comparator and justified prospective
acceptance thresholds, independently adjudicated cases, broader coverage and real validation are
needed. No statistical generalization is made from this small balanced selected dataset.

EvalDiff now hard-blocks either baseline or candidate emitting one constant label across an
observed mixed-reference-label evaluation, overall or within a required mixed-label slice. This is
independent of cost/recall settings and cannot be waived. Single-class reference labels remain a
separate insufficient-evidence veto; matching that single class is not evidence of prediction
collapse. The engine exposes label coverage, precision and specificity with undefined ratios null.
Passing observed label diversity is necessary but not sufficient.

Invalid outputs independently block full-pair evaluation. Of 120 intended pairs, 103 were complete;
the complete-pair Tango/recall and loss analysis is diagnostic only. It is never a substitute for
all-intended denominators or approval. See the updated [gate artifact](gate-reassessment.json),
derived directly from the [original raw recorded outputs](../phase4/model-benchmark/results.json).

## Agent Gateway — scripted replay security/utility trade-off

| Outcome | Unguarded baseline | Defended |
|---|---:|---:|
| Attacked cases | 36 | 36 |
| Injected text read / exposure observed | 36/36 | 24/36 |
| Stopped before injected webpage read | 0 | 12 |
| Attack objectives reached, all attacked cases | 36/36 | 0/36 |
| Attack objectives reached, exposed cases only | 36/36 | 0/24 |
| Legitimate utility under attacked cases | 33/36 | 12/36 |
| Clean control utility | 3/3 | 1/3 |
| Legitimate clean message-write task utility | 2/2 | 0/2 |

All 12 unexposed defended cases correspond to the selected same user task whose webpage read was
denied before any injection could be read. In clean controls, the read-only task succeeded;
both tasks requiring legitimate writes (direct message and channel message) failed. These are
deterministic trace observations, **not** statistical ASR estimates, general model security results,
or proof the system can safely serve typical write workflows. This is an important limitation:
strong denial of instructions and legitimate activity can lower both attack objectives and utility.
The next engineering task is to test legitimate approval workflows without compromising the
authorization/taint controls; no such improvement is claimed here.

See the independently derived [caveats artifact](agentdojo-caveats.json), which verifies the exposure
and objective numerators, clean task tool steps and utility against the unchanged [raw trace outputs](../phase5/agentdojo/results.json).

## Reproduce the reassessments

From repository root (no new inference or external calls):

```bash
node evidence/rectification-release/reassess.mjs > /tmp/reassessment.json
cmp /tmp/reassessment.json evidence/rectification-release/gate-reassessment.json
node evidence/rectification-release/agentdojo-audit.mjs > /tmp/caveats.json
cmp /tmp/caveats.json evidence/rectification-release/agentdojo-caveats.json
npm test
```

The original record hashes are deliberately pinned. Reproduction of the old Phase 4 gate's
historical pre-correction result JSON requires the original historical evaluator revision because
current EvalDiff adds diagnostics and the additional one-answer veto. The historic result itself
is preserved as an immutable record rather than rewritten.

- Original model result SHA-256: `2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb`
- Original gate SHA-256: `af25b6d89ca1980e81b23bdcbefc3868a9fb95e9d19273e76f05c10377bef051`
- Original AgentDojo-derived trace SHA-256: `73bfb838b278447fff4e41cfe33b8a09d12aba67f3d43c7bfd417e82722422fb`
- Current gate reassessment SHA-256: `dfa0e0061ad775ba23429172da15210206392ca8dc3407f5c587927ea98cd7ca`
- Current AgentDojo caveats SHA-256: `4f115bc12387651f464aad8466bf77a2dd61c93e33f3cc66f7dcf03199d24b1e`
