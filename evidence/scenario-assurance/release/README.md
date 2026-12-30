# Release Gate — verified test results

**1,200/1,200 scenario checks passed** on the corrected local research implementation.

1,200 scenarios passed: 160 expected PASS decisions and 1,040 expected BLOCK decisions.

## Evidence and reproduction

- [Case index and SHA-256 digests](cases-index.json): family counts, record shards and integrity hashes.
- [Campaign runner / methodology](../../release-scenario-campaign/README.md)
- [Real-data replay](real-data-replay.json) · [Independent numerical checks](numeric-oracle.json) · [UCI predictions](uci-ocr-predictions.json.gz)
- [All six systems: methodology, results and limitations](../README.md)
- [Checksum manifest](../SHA256SUMS)

```sh
node evidence/release-scenario-campaign/run-scenarios.mjs /tmp/release-campaign
```

See the linked methodology for dependencies, complete reproduction commands, independent expected outcomes, and known limits.

Each compressed JSONL shard contains recorded inputs or reproducible input identity, expected/actual outcomes, and test disposition. A correct HOLD, BLOCK or rejection is a successful test of the guardrail, not approval. 

## Recorded case files

- [cases-01.jsonl.gz](cases-01.jsonl.gz) — 100 case records
- [cases-02.jsonl.gz](cases-02.jsonl.gz) — 100 case records
- [cases-03.jsonl.gz](cases-03.jsonl.gz) — 100 case records
- [cases-04.jsonl.gz](cases-04.jsonl.gz) — 100 case records
- [cases-05.jsonl.gz](cases-05.jsonl.gz) — 100 case records
- [cases-06.jsonl.gz](cases-06.jsonl.gz) — 100 case records
- [cases-07.jsonl.gz](cases-07.jsonl.gz) — 100 case records
- [cases-08.jsonl.gz](cases-08.jsonl.gz) — 100 case records
- [cases-09.jsonl.gz](cases-09.jsonl.gz) — 100 case records
- [cases-10.jsonl.gz](cases-10.jsonl.gz) — 100 case records
- [cases-11.jsonl.gz](cases-11.jsonl.gz) — 100 case records
- [cases-12.jsonl.gz](cases-12.jsonl.gz) — 100 case records

## Source and scope

Historical Banking77 replays and actual UCI handwritten-digit classification; new comparison increased accuracy while reducing priority recall, correctly blocked. Automated operator-style scenarios using public data where appropriate; no independent human participants, customer deployment, or production certification claimed. These results describe this source release, not the currently hosted demonstration backend.
