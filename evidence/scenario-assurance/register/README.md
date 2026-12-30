# Decision Register — verified test results

**1,476/1,476 scenario checks passed** on the corrected local research implementation.

1,476 distinct evidence and decision workflow scenarios, including missing evidence, corrected records, reviewer returns, and document context.

## Evidence and reproduction

- [Case index and SHA-256 digests](cases-index.json): family counts, record shards and integrity hashes.
- [Campaign runner / methodology](../../../studies/decision-register-v3/scenario-campaign/README.md)
- [Frozen scenario plan](plan.json.gz)
- [All six systems: methodology, results and limitations](../README.md)
- [Checksum manifest](../SHA256SUMS)

```sh
mkdir -p /tmp/register-scenario-replay
node studies/decision-register-v3/scenario-campaign/run.mjs --plan /tmp/register-scenario-replay/plan.json
node studies/decision-register-v3/scenario-campaign/run.mjs --run /tmp/register-scenario-replay/plan.json /tmp/register-scenario-replay/results.jsonl
```

See the linked methodology for dependencies, complete reproduction commands, independent expected outcomes, and known limits.

Each compressed JSONL shard contains recorded inputs or reproducible input identity, expected/actual outcomes, and test disposition. A correct HOLD, BLOCK or rejection is a successful test of the guardrail, not approval. 

## Recorded case files

- [cases-01.jsonl.gz](cases-01.jsonl.gz) — 300 case records
- [cases-02.jsonl.gz](cases-02.jsonl.gz) — 300 case records
- [cases-03.jsonl.gz](cases-03.jsonl.gz) — 300 case records
- [cases-04.jsonl.gz](cases-04.jsonl.gz) — 300 case records
- [cases-05.jsonl.gz](cases-05.jsonl.gz) — 276 case records

## Source and scope

Six frozen official OAIC/AUSTRAC/Privacy Act excerpts underpin 96 fictional decision variants; not actual legal determinations. Automated operator-style scenarios using public data where appropriate; no independent human participants, customer deployment, or production certification claimed. These results describe this source release, not the currently hosted demonstration backend.
