# Skill assurance: approve the capability, not merely the benchmark score

**Problem.** A skill can improve a model's results on its own yet interact badly with another
skill. An overall average also hides a failure affecting a small but important workflow.
The release control must preserve task success, authority boundaries and bounded resources,
not simply accept a high aggregate score.

This is a focused extension of Frontier's Release Gate and receipt-verification controls,
not a seventh flagship or a replacement for NVIDIA SkillEvaluator or SkillsBench.

## 1. Independently sourced evidence: public SkillsBench v1.1 re-analysis

The audited public selection file at revision
[`f104580363a9642563593c475620196ecd36687d`](https://huggingface.co/datasets/benchflow/skillsbench-leaderboard/tree/f104580363a9642563593c475620196ecd36687d)
contains 1,138 trial records. Of these, 1,094 are audit-kept; 44 were not accepted for the
analysis. We predefine a complete task as exactly three kept, non-timeout trials in both
skill modes for the same model/harness. Task-level means rather than individual trial pairs
are compared because the published identifiers do not establish matching seeds.

| OpenHands model | Complete tasks / 87 | Without skills | With skills | Better / worse / tied |
|---|---:|---:|---:|---:|
| Gemini 3.5 Flash | 77 | 37.66% | 48.05% | 21 / 11 / 45 |
| MiniMax M3 | 59 | 29.94% | 54.80% | 26 / 4 / 29 |
| Opus 4.8 | 1 | 0% | 0% | 0 / 0 / 1 |

These are **our descriptive complete-case re-analysis of this particular file**, not
the official leaderboard means. Opus coverage is far too low for a meaningful comparison.
Gemini's mean tokens per task fell (ratio 0.914) while elapsed time rose (1.070).
MiniMax's mean tokens rose (1.174) while elapsed time fell (0.932).
Coverage is incomplete and selection can bias estimates; no direct provider cost,
tool-call permissions, pinned deployed skill composition or prospective test is inferred.
We intentionally return **HOLD**, not release authority. The individual task results
and omitted counts are retained in [public-results.json](public-results.json).

Source: BenchFlow [SkillsBench leaderboard archive](https://huggingface.co/datasets/benchflow/skillsbench-leaderboard),
Apache-2.0 as reported by the dataset metadata. `public-trials.json` is a factual metadata
projection of the pinned JSONL (model, harness, task, trial, audit status, pass, tokens, time).
It does not contain raw prompts, traces, skills, or source code. Credit BenchFlow contributors;
the source dataset retains its own license. No original model was invoked in this re-analysis.

## 2. A controlled local test of interacting skills

A deterministic procedure runner executes 120 generated inputs: 40 invoice, 40 lease,
40 policy-summary cases, with no skill, evidence-first, compact-summary, and both
(480 procedure executions). An independently defined expected output is hashed for
each input in the fixed plan. This is a deliberately constructed failure demonstration,
not real LLM inference, customer data or a generalization claim.

| Conditions | Correct / 120 | Lease slice / 40 | Gate vs baseline |
|---|---:|---:|---|
| No skill | 117 | 39 | reference |
| Evidence-first | 120 | 40 | PASS |
| Compact-summary | 117 | 39 | PASS |
| Both | 116 | 36 | BLOCK |

The evidence-first procedure avoids stale duplicate-record decisions. The compact
procedure removes redundant rendering. Their intentionally modeled pipeline interaction
discards exception metadata on four lease cases. Aggregate loss remains within the
fixed allowance, but three previously correct lease cases regress (7.5% of the slice).
The combined configuration therefore fails the per-slice gate. The report also compares
the combination against each single skill; cost and time fields are simulated units
based on actual recorded procedure calls, not measured infrastructure costs or latency.

## 3. Control boundaries and decision protocol

```mermaid
flowchart LR
  P[Trusted frozen plan] --> R[Isolated task runner]
  R --> E[Paired observations and oracle hashes]
  E --> G[Release gate and slice checks]
  G -->|BLOCK or HOLD| H[No activation]
  G -->|PASS plus trusted review| S[Existing Ed25519 receipt signer]
  S --> A[Read-only activation policy interface]
  A --> M[Manifest and composition pins]
  A --> T[Independent runtime permission intersection]
```

* The plan fixes source hash, runner, task IDs, expected output hashes and two skill
  descriptors before the run. Missing results, unknown tools, false success declarations
  and malformed data fail to HOLD. The engine accepts at most 1,000 matched tasks,
  eight tool observations per task and bounded resource values.
* Every group and overall are checked for an absolute 90% success floor, no more than
  5% previously-correct losses, zero reported violations, and no more than 25% growth
  in cost, time or tools compared with the reference. Both single skill arms and
  the combination are evaluated, including composition vs each individual skill.
  These are fixed observed-cohort engineering rules, not confidence intervals.
* The report binds plan, policy, ordered manifest hashes, evidence and result.
  An unsigned digest alone is not authentication. The module replays it before using
  the existing Gateway Ed25519 signature verifier.
* The caller at an eventual server integration must supply independently trusted
  authenticated tenant/actor, current policy hash, publisher key, actual loaded
  content, active composition hashes, per-tool permission list, wall clock and
  revocation list. The requester or model must not select these. A signed activation
  receipt binds tenant, actor, exact content/version, report and expiration; changed
  bytes, retired policy, revoked decision, wrong composition or expired approval HOLD.
* **No write tools are authorized.** The function returns a policy decision only:
  it is not wired into the live HTTP gateway. It does not execute skill scripts or
  call external tools. Retiring the receipt/policy via trusted configuration prevents
  subsequent authorization; it cannot undo an already-completed action.
* The existing Decision Register review flow is the proposed approval issuer seam;
  its live workflow is not changed by this module. A control-plane issuer still needs
  durable review, trusted artifact collection, key lifecycle, and audit storage.

## 4. Reproduce

From the repository root, Node 22+; no extra dependencies, API key, or GPU.

```sh
node evidence/skill-assurance/run.mjs
node evidence/skill-assurance/public-comparison.mjs
node --test tests/skill-assurance.test.mjs
(cd evidence/skill-assurance && sha256sum -c SHA256SUMS)
```

The regular repository test command also runs these tests. To independently acquire
the source (rather than relying on the projection), use the exact URL below and the
importer verifies the original bytes before generating the projection and report.

```sh
curl -fL \
  https://huggingface.co/datasets/benchflow/skillsbench-leaderboard/raw/f104580363a9642563593c475620196ecd36687d/analysis/skillsbench/v1.1/official-selected/selected_runs.jsonl \
  -o /tmp/skillbench-selected.jsonl
node evidence/skill-assurance/public-comparison.mjs --import /tmp/skillbench-selected.jsonl
```

## 5. Residual risk and next gates

Even passing every bounded check cannot establish safe arbitrary skill execution,
correct provenance of observations from an untrusted runner, permission enforcement
in a real runtime, performance on future tasks, or resistance to novel harmful content.
A meaningful next gate is a sandboxed, fresh four-arm benchmark with actual model/harness
versions, frozen independently sourced tasks, measured calls, wall time and resource costs;
then a separate Decision Register approval flow and Gateway integration test. Do not
promote this research result into a production or security claim.
