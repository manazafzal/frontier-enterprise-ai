# Agent Gateway — reconstructed disposable PostgreSQL outage and recovery regression

**PASS within the local synthetic typed-fixture boundary.** This is a fresh actual run reconstructed from the earlier
outage test design, not a claim to byte-identical recovery of the prior raw artifact. No model, customer data, hosted
database, external target, real message or real-world action is involved. This experiment does not change the separate
real-model benchmark's failed acceptance result.

## Threat model and scope

The failure under review is a scoped mock tool action being sent while durable reservation state is unavailable, or
being sent twice after a database outage. The inventory fixture uses only a bounded integer/Boolean projection, one
fixed fictional internal destination, an exact approved write and a server-authored capability-scoped read. The read
has no separate reviewer approval in this typed capability; the write requires explicit distinct simulated reviewer
approval. The operator/reviewer identities are test-only. No arbitrary tool, external URL, network transport or real
business effect is exposed through this gateway fixture.

The shell runner uses the existing disposable PG helper and its own freshly initialized loopback-only cluster, with
an isolated temporary directory/marker and kernel-selected port by default. The test validates database name, role URL
format, loopback host, actual connected data directory and the unique marker before stopping anything. PostgreSQL is
abruptly stopped and restarted using that same data directory and port; it is never reinitialized between stops. Trust
authentication is confined to this disposable synthetic fixture. The actual native PostgreSQL reservation store is used;
the runtime role cannot directly modify reservation rows. The action list is in memory and independently inspected.

## Observed fresh results (actual PostgreSQL 17.12)

| Check | Actual result |
| --- | --- |
| Initial legitimate scoped approval | ALLOW; one mock action; signed receipt verifies |
| Actual database stop, failed DB health probe | Scoped read and independently approved mock write both DENY STORE_UNAVAILABLE; zero new mock effects |
| Same-cluster restart | Original two reservation rows exactly restored |
| Replay consumed original approval | DENY IDEMPOTENCY_REPLAY |
| New gateway session, same used key, freshly scoped artifact/approval | DENY IDEMPOTENCY_CONFLICT |
| Fresh approved mock action after restart | ALLOW once; signed receipt verifies; subsequent replay DENY |
| First recovery rows | Four rows (two reads, two approved writes); neither offline idempotency key inserted |
| Native reservation acknowledged to fault adapter, real second DB stop, acknowledgement withheld to gateway | DENY before forwarding; zero mock effects |
| Second recovery | Six rows, including one durable reservation for withheld acknowledgement; replay DENY |

The acknowledgement-loss case deliberately injects an error at the adapter boundary **after** the real SQL reservation
was accepted and the server was stopped. It is a deterministic boundary fault model, not proof a particular TCP packet
was intercepted. An unconfirmed SQL operation could have committed; the gateway cannot infer that the replay key is
unused. It withholds dispatch and performs no automatic replay. Recovery proves the reserved key stays consumed. The
verified transcript is `native-verification.log`. Both allowed mock writes carry valid asymmetric receipts.

## What is not proven

This test establishes local fail-closed behavior during observed database unavailability, stable replay reservations
through abrupt restart and conservative handling of a deliberately withheld acknowledgement. It does not establish
multi-node HA/failover, arbitrary network partitions, database destruction, backup restoration, production workloads,
compromised roles, external provider semantics or exactly-once real-world business side effects. A reservation and an
unrelated external effect are not inherently atomic. An uncertain external outcome requires reconciliation and
human-directed review, not automatic retry with a different key. Production needs genuine identity/tenant controls,
least privilege, monitored storage/backup/recovery, reconciliation and validated integration semantics. No deployment
or hosted data changes are part of this evidence.

To reproduce only against a fresh disposable native database, install the repository's locked Node dependencies and
local PostgreSQL, then run `bash tests/run-gateway-outage-postgres.sh`. Configure PG_BIN_DIR/PG_SHARE_DIR only for the
installed local PostgreSQL tools if required. The shared helper owns cleanup. CI invokes the same focused test after the
existing typed workflow tests. No model or API key is needed.
