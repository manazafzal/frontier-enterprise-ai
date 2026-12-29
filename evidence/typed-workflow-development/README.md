# Typed mock workflow (fresh local rebuild)

This candidate was freshly rebuilt on canonical 9c9f272 after the prior scratch
candidate was lost. The source, tree and results here are newly verified, not
restored copies of the unavailable older tree. Original autonomous model
diagnostics remain 3/9 clean on each model, with legitimate writes 0/6; the
9/9 here is a separate deterministic controlled workflow test, not a model score.
No LLM was executed in this candidate. No held-out cases or answers were used.

## Operator walkthrough and architecture

A trusted operator selects a predeclared fictional typed capability (record,
destination, reviewer and bounded integer/Boolean/enum fields). The selected
workflow reads only that record, projects the declared fields, and shows the
exact canonical proposal and hash. A distinct simulated reviewer must approve
that exact hash; rejection or cancellation stops it. A commit atomically
reserves replay keys in native PostgreSQL, checks token expiry, invokes only
the internal synthetic mock, checks the actual mock effect, recomputes and
verifies Ed25519 receipt request/result hashes, then saves the receipt and mock
effect in one verified journal event. There is no external transport or real
action. A model may advise an operator outside this boundary but cannot select
tools or approve a write. Unknown/opaque/free-text inputs fail closed.

- `apps/typed-artifact-policy.mjs`, `apps/artifact-provenance.mjs`: explicit
  trusted schema, immutable session-local artifacts, exact projection and
  approvals; original source/taint retained, private labels retained.
- `apps/typed-workflow.mjs`: serialized fixed state machine, READING → PROPOSED →
  APPROVED → COMMITTING → VERIFIED; terminal FAILED, ABORTED, UNCERTAIN, or
  local UNAVAILABLE safety stop after an unconfirmed journal append.
- Existing Agent Gateway owns reservation, signing and scope checks. The
  new factory accepts only its in-process mock upstream.
- `migrations/mock-workflow-audit.sql`: separate durable journal, runtime has
  INSERT/SELECT but not UPDATE/DELETE. **A compromised runtime with INSERT
  privilege can fabricate append events; the hash chain is not independently
  anchored. A privileged administrator can rewrite/truncate the journal.**
  Signed receipt authenticity is verified separately; a valid prefix does not
  prove no truncation. This is not hosted tenant isolation or authenticated
  human-review infrastructure. On restart, a duplicate workflow ID is blocked,
  not resumed. An uncertain outcome is not retried automatically.
- Replay reservation and final audit append are separate transactions; the
  mock effect is process-local, verified evidence durable. No exactly-once
  external business effect, real data, customer deployment or model safety claim.

Why enterprise-relevant: tool choice is a business authorization problem.
A model's helpful answer does not guarantee the correct downstream action.
Constrained workflows keep control and audit with the system and reviewer.

## Fresh verification

Three typed workflow schemas (inventory, quality, maintenance) each tested on
three separate fictional records. Expected payloads are independently authored
test assertions. **9/9** exact expected payload/destination, verified receipt,
one mock action amid three concurrent commit attempts, persisted event chain.
Runtime rewrite/delete capability is not granted (native test verifies delete
denial); changed event digest rejected, duplicate workflow ID blocked. Separate
native checks for cancellation/rejection, malformed data, precommit journal
unavailability, post-effect uncertainty and missing approval acknowledgement.
The native workflow suite has 14 named checks + wrapper (15/15 TAP); direct
typed-projection suite has 4 named checks + wrapper (5/5), including two
different valid records and 8 concurrent calls → 1 mock effect each, native
reservation hash matches signature. Both test suites use the existing shared
disposable PostgreSQL helper, no hosted database or real action.

Run `npm test`, `npm run lint`, then:
```sh
bash tests/run-typed-artifact-postgres.sh
bash tests/run-typed-workflow-postgres.sh
```
Fresh local native logs accompany this document. Trust-authenticated disposable
loopback DB is test-only. No remote publish or deployment was performed.
