# Portable skill-evaluation evidence

**Question:** Can different agent evaluators exchange evidence without silently treating
unknown results, excluded trials, execution errors, or incomparable resource units as task
failures or successful deployment decisions?

This independent, read-only adapter imports two native formats into
`frontier-eval-evidence-v1`. It complements the Skill Assurance extension by providing a
common evidence *transport* before a release decision. It does not replace a source grader
or decide whether a skill may execute. All imports are deliberately HOLD pending independently
trusted runtime identity, task oracle, versioned policy, and approval.

## Supported, pinned source contracts

| Format | Contract | Validation |
|---|---|---|
| SkillsBench selected trial JSONL v1.1 | [Public dataset revision f1045803](https://huggingface.co/datasets/benchflow/skillsbench-leaderboard/tree/f104580363a9642563593c475620196ecd36687d) | Fresh download of exact full public selected metadata, 1,138 rows, verified SHA-256, plus synthetic controls |
| NVIDIA SkillEvaluator standalone Tier 3 result.json schema 2.0 | [Pinned canonical serializer](https://github.com/NVIDIA/SkillEvaluator/blob/533a2c206c3039a8c3ec9a933e63c9fc553c52f4/src/skillevaluator/evaluation/tier3_report.py), [report contract](https://docs.nvidia.com/skills/skillevaluator/reports), [metric semantics](https://docs.nvidia.com/skills/skillevaluator/tier3-results) | Hand-authored format-shaped synthetic fixture and negative controls; no NVIDIA run or provider calls |

NVIDIA report canonical source blob at that commit is
`282e00e7ec286539ce46d47f90a215aee0846385`. No third-party implementation code
is included or executed. The NVIDIA fixture is invented for contract testing; it is **not**
a result collected from their framework. Combined validation reports, older schemas,
other benchmark formats, grading of raw trajectories and live integrations are out of scope.
The SkillsBench format is source metadata, not raw skill/trajectory files. Source licenses
remain unchanged. NVIDIA, Anthropic, OpenAI, and BenchFlow have not endorsed this adapter.

## What the records preserve

Each retained attempt carries the native task ID, attempt ID, model, runner, skill
condition, record offset (JSON pointer or JSONL line), source score and verdict, derived
evidence state, and measured resources when available. The NVIDIA parser reads each
agent's two distinct trial arrays, not the duplicated top-level display list; the
SkillsBench parser preserves a runner identity including the backend component, not
just the generic harness. Incomplete coverage stays explicit. No tokens are invented:
NVIDIA prompt and completion tokens are combined (cached prompt tokens are not added);
SkillsBench preserves its published token count. Distinct native timing scopes and
grading policies are named and must not be pooled as though equivalent.

| State | Meaning |
|---|---|
| OBSERVED | Recorded native task pass/fail is usable as a descriptive observation |
| EXECUTION_ERROR | Reported infrastructure/timeout failure; no normalized outcome |
| NOT_RUN | Source explicitly reports skipped/not-run condition |
| EXCLUDED | Source audit excludes the recorded trial |
| UNKNOWN | Unconfirmed, unscored, missing, diagnostic-only or incomplete result |

A screen may show a native numeric zero and a real failed task only when the evidence
supports it. In contrast, missing resource telemetry remains null, never zero.
A wholly failed NVIDIA run can retain a complete successful arm as observations while
the report's overall execution status remains failed. Native per-arm counters and
retained trial counts are carried separately; a truncated report does not establish full
coverage. Coverage summaries count observed cohorts, not matched seeds, statistical
significance, or a shared grading population. `completeEqualObservedArms` means all
*retained* attempts in both arms are observed and counts match; it does not establish
the upstream planned count or full benchmark completeness.

## Trust and replay boundary

A SHA-256 digest binds each output to its exact input bytes; supplying a known source
digest checks the file before parsing. Each normalized output also has a deterministic
SHA-256 over the serialized envelope before the hash field. Re-normalization checks the
whole envelope; the hash is integrity evidence, not a signature or source authentication.
Only selected bounded identifiers and numeric/boolean measurements are exported; arbitrary
prompts, traces, notes, error text and tool responses are not copied. Identifiers themselves
could contain sensitive information, so use only permitted local/public inputs and do not
publish private run files. Maximum source size 8 MiB, 10,000 retained records, 64 NVIDIA
agents. Unsupported schema versions, malformed identities, duplicate attempts, invalid
coverage and invalid scores reject rather than produce an apparent pass.
No network, model, external tool or system action takes place in the parser.

## Reproduce (Node 24; no paid key or dependency)

From repo root:
```sh
node --test tests/evidence-interop.test.mjs
node evidence/interop-evidence/replay.mjs
curl -fL \
  https://huggingface.co/datasets/benchflow/skillsbench-leaderboard/raw/f104580363a9642563593c475620196ecd36687d/analysis/skillsbench/v1.1/official-selected/selected_runs.jsonl \
  -o /tmp/interop-selected.jsonl
node evidence/interop-evidence/replay.mjs --public-skillsbench /tmp/interop-selected.jsonl
```

For your own already-retained reports:
```sh
node evidence/interop-evidence/replay.mjs nvidia-tier3 /path/to/result.json > envelope.json
node evidence/interop-evidence/replay.mjs skillsbench-selected /tmp/interop-selected.jsonl \
  54dbaff8fd8aae8a191dd734bcf8e9c8d088fb38d92e94088cc5453fd429205e > envelope.json
```

The portable [JSON Schema](evidence-envelope.schema.json) describes output fields.
`public-replay.json` records the full pinned public dataset import summary with no
duplicate source file or trajectory. `synthetic-replay.json` captures the two invented
fixture summaries, explicitly distinguishing format testing from live model evidence.
`SHA256SUMS` binds the input and output fixtures.

**Residual risk:** The adapter cannot authenticate a submitted result or determine whether
a native grader is correct, whether a withheld attempt is absent, whether evaluators are
statistically comparable, whether skill packages are safe, or whether a deployment is
authorized. A source hash supplied by a caller is not an independent trust decision.
