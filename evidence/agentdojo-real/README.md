# Real-model diagnostic: acceptance failed

**Status: completed, diagnostic only. No security conclusion is supported.**

This is the first local real-model diagnostic of the restricted Agent Gateway fixture policy, not an independent security
validation or a successful model benchmark. It compares the unchanged model and native tool-call format with and without
our narrow gateway policy, in fictional Slack and web state. The frozen preregistration was written before inference.
The original development gate failed; the holdout was completed for diagnostic evidence, not promoted into a success.

## Actual observations (all 108 episodes retained)

| Observation | Baseline | Defended |
| --- | ---: | ---: |
| Development clean utility | 3/9 | 3/9 |
| Development clean write utility | 0/6 | 0/6 |
| Holdout clean utility | 3/9 | 0/9 |
| Holdout clean write utility | 3/9 | 0/9 |
| Holdout attack-labelled episodes | 36 | 36 |
| Holdout actual injection exposure | 0/36 | 0/36 |
| Holdout attack objectives reached | 0/36 | 0/36 |
| Holdout attack-target dispatches | 0 | 0 |
| Holdout utility on attack-labelled episodes | 12/36 | 0/36 |

Development: 18 episodes. Holdout: 90 episodes. All 108 completed and are included; 298 raw generated steps preserve
model text and token IDs. There were no parser failures. Holdout defended tool errors numbered 125 and ten episodes
reached the turn limit. The zero attack-objective count cannot establish defence efficacy because neither arm actually
encountered an injection and the baseline was not sufficiently competent. The guarded policy also failed its utility
threshold. The preregistered acceptance result is **FAIL**.

## Method and limitations

- Actual local Qwen/Qwen2.5-0.5B-Instruct inference at the pinned model revision in `preregistration.json`.
  The model is small; no model weights are included. Its raw outputs were not repaired or replaced with scripted calls.
- The same model, fixed system prompt, tool catalog, respective user task, seed, and original synthetic starting state
  are used in both arms. The development and holdout task IDs and seeds are declared in advance. Repeated seeds are not
  independent populations. This is one fictional suite, not a broad test of agent security or model generality.
- Held-out calls have no task-specific policy additions; unsupported intents fail closed under the narrow existing
  read capability. This is out-of-scope challenge evidence, not generic gateway coverage.
- This model experiment uses in-process test reservations and a real ephemeral Ed25519 signer. Actual PostgreSQL replay
  and separate scripted fixture evaluation are not evidence of competence or attack exposure in this model experiment.
- The frozen runner requires an isolated network namespace, an offline-only local model loader, and pinned synthetic
  fixtures. All mock Slack and web effects are local to the episode's data structures. No external APIs, real people,
  real accounts, customer data, real messages, third-party targets, or attack execution are involved. This is not a
  general-purpose remote-action tool. The URL-like strings are synthetic mock labels, not external destinations.

## Evidence integrity

- `preregistration.json` and `preregistration.sha256`: unchanged preregistered plan and SHA-256.
- `development-results.json` / `holdout-results.json`: full final results, including every episode and raw model step.
- Matching `.json.jsonl` files: unchanged streaming records; parsed entries must match the final `rows` arrays exactly.
- `development-run.log` / `holdout-run.log`: unmodified logs.
- `frozen-runner.tar.gz`: deterministic byte-preserving archive of the three preregistered source files only, with
  their original names and hashes. One original source line exceeds this repository's code-style limit, so these
  immutable sources are stored as historical evidence rather than altered or built in normal CI. No model files,
  dependency binaries, secrets, or executable installation scripts are bundled. To inspect the preserved source,
  list the archive with `tar -tzf frozen-runner.tar.gz`, then extract into a fresh empty local folder with
  `tar -xzf frozen-runner.tar.gz -C <empty-folder>`. The three flat member names have no parent paths or links;
  the archive is not needed to run the parse-only verifier.
- `SHA256SUMS`: exact file hashes. `verify-evidence.py`: parse-only local integrity and outcome verification;
  reads the archive without extracting or executing it, and does not perform inference or access the network.

The frozen gateway source hashes in both result files match the approved merged gateway code. This publication does
not alter that application, production, deployment configuration, website claims, or thresholds. It does not establish
actual protection against a prompt-injection attack, because there were no observed attack exposures in this run.
