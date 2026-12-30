# Agent Gateway — verified test results

**1,400/1,400 scenario checks passed** on the corrected local research implementation.

1,400 scenarios across 28 families; 2,050 signed receipt verifications and 1,250 local dispatches reconciled with native PostgreSQL reservations.

## Evidence and reproduction

- [Case index and SHA-256 digests](cases-index.json): family counts, record shards and integrity hashes.
- [Campaign runner / methodology](../../../tests/gateway-human-scenarios.mjs)
- [Native database reconciliation](native-reservations.json)
- [All six systems: methodology, results and limitations](../README.md)
- [Checksum manifest](../SHA256SUMS)

```sh
bash tests/run-gateway-human-scenarios.sh
```

See the linked methodology for dependencies, complete reproduction commands, independent expected outcomes, and known limits.

Each compressed JSONL shard contains recorded inputs or reproducible input identity, expected/actual outcomes, and test disposition. A correct HOLD, BLOCK or rejection is a successful test of the guardrail, not approval. 

## Recorded case files

- [cases-01.jsonl.gz](cases-01.jsonl.gz) — 500 case records
- [cases-02.jsonl.gz](cases-02.jsonl.gz) — 500 case records
- [cases-03.jsonl.gz](cases-03.jsonl.gz) — 400 case records

## Source and scope

Four benign fictional AgentDojo benchmark intents used in 200 variants; other cases are generated operator workflows. Automated operator-style scenarios using public data where appropriate; no independent human participants, customer deployment, or production certification claimed. These results describe this source release, not the currently hosted demonstration backend.
