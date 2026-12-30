# Agent Gateway replay and idempotency ledger

Phase 5 local-only PostgreSQL candidate. Nothing was deployed to production or
applied to a hosted Supabase project. The legacy firewall fixture store is
unchanged; the new Agent Gateway's server-mode reservation path has no
in-memory replay fallback.

## Runtime contract and trust boundary

`createPostgresGatewayStore(queryable)` in `gateway-postgres.mjs` requires a
trusted, parameterized PostgreSQL client or pool. Its `reserve` operation accepts
`{ tenant, actor, idempotencyKey, requestHash, nonce, expiresAt }`; nonce and
expiry may both be null for requests not bearing an approval. Identity and
canonical request hash must come from authenticated server context, not
untrusted tool responses or JSON-RPC metadata. The single-bearer loopback HTTP
profile maps its configured credential to one stable principal across transport
sessions and token rotation. Approval tokens remain session-bound. Separate
single-credential instances sharing a ledger must use distinct, trusted
`principalId` values (launcher: `AGENT_GATEWAY_PRINCIPAL_ID`), selected by the
server operator, never by a request. The default is only for a single local
research principal; multi-user support is not claimed. Historical research reservations made under randomly minted actors
are not automatically migrated; reconcile any real outstanding operations
before moving this pattern to a shared deployment.

The local server's credential
is a dedicated backend login granted `agent_gateway_runtime` membership, not
the database owner. Run the reservation as an **autocommit** statement or commit
the transaction before forwarding any tool call. Do not dispatch from an
uncommitted transaction.

The private schema migration is deliberately outside the public Data API.
It creates two distinct NOLOGIN roles: `agent_gateway_owner` owns the restricted
capability and the ledger; `agent_gateway_runtime` has only schema USAGE and
EXECUTE on that function. The definer function has a pinned search path and
qualified table names, no dynamic SQL, and returns only an enum. It accepts
identity as an argument because the trusted backend already authenticates
it; it is not a public RPC or an independently authenticating user-facing
database interface. Do not give end users or exposed Supabase roles membership.
FORCE RLS allows only the capability owner to insert and read the ledger.
Migration requires administrative privileges and must be reviewed before any
deployment. It intentionally does not grant any hosted credential access.

## Atomic reservation and semantics

The statement calls `agent_gateway_private.reserve_action` with six bound
parameters. The database inserts one row under two simultaneous uniqueness
constraints:

* `PRIMARY KEY (tenant, actor, idempotency_key)`: same key is one dispatch
  opportunity per authenticated principal; a different hash under the same key
  is explicitly rejected.
* `UNIQUE (tenant, nonce)`: approval nonce cannot be used by **another actor
  in the same tenant**, and is never reused after acceptance. Tenant isolation
  permits another tenant's independent key/nonce. Nonce-null safe actions can
  still be deduplicated by the principal's idempotency key.

Both checks must succeed before ALLOW may be forwarded. PostgreSQL serializes
conflicting insertions at its unique indexes; a single transaction cannot
reserve just one of the two keys and proceed. The DB clock validates supplied
approval expiry before the insert and re-checks it after any uniqueness wait.
If a lock wait crosses expiry, the reservation is burned and EXPIRED returned
instead of dispatching. This intentionally prioritizes safe failure. Runtime
logic must not infer external success or replay a tool result from a reserved
row.

The result is one of RESERVED, REPLAY, IDEMPOTENCY_REPLAY,
IDEMPOTENCY_CONFLICT, EXPIRED, INVALID_RESERVATION or STORE_UNAVAILABLE.
Only RESERVED means `accepted: true`. Errors, unexpected result shapes,
database unavailability and ambiguous commits deny dispatch. A repeated
idempotency key with the same hash does not replay cached success; it is denied.
Rows are retained after expiry, making nonce reuse impossible for this ledger.
They contain no tool payloads or tool outputs, only canonical hashes and scoped
keys. Future retention needs an explicit threat model and security review.

**Guarantee:** at most one dispatch opportunity for the same scoped
idempotency key or nonce while its durable row exists. No exactly-once
external effect claim: a crash after a committed reservation and before (or
during) forwarding can leave an uncertain outcome. Do not automatically retry
with a new key or infer that an action succeeded. An external tool requiring
exactly-once application effects would also need its own idempotent transaction
or reconciliation mechanism.

## Reproduce locally

Install the pinned Node dependencies from the repository's lockfile; install a
local PostgreSQL server and client (the verified run used PostgreSQL 17.12 and
pg 8.16.3). The integration suite creates a fresh disposable localhost-only
database with a short-lived trust-authenticated cluster; never reuse the script
against an existing or hosted service.

```sh
node --test tests/gateway-postgres.test.mjs
bash tests/run-gateway-postgres.sh
# If the binaries are not on PATH:
PG_BIN_DIR=/path/to/postgresql/bin PG_SHARE_DIR=/path/to/postgresql/share \
  bash tests/run-gateway-postgres.sh
```

The integration suite requires 16 distinct PostgreSQL TCP backend connections.
It asserts 1/16 acceptance for a same-nonce race and a same-idempotency-key race;
the other 15 are explicitly rejected. It also verifies changed hashes,
principal/tenant scoping, replay after reconnect, rollback, invalid expiry,
expiry during a lock wait, and forbidden direct ledger/anonymous access.
`evidence/phase5/gateway-postgres-test.log` records the measured run.

The local test cluster is not a hosted database and its localhost-only test
authentication is not production configuration. Deployment would require a
private connection with TLS, restricted login credentials and connection
timeouts, role membership review, backups, budget and monitoring. No external
tool calls are made by these database tests.


### HTTP principal continuity regression

Run `npm run test:agent-gateway-principal` for a fresh disposable PostgreSQL
cluster and two independently credentialed single-principal loopback gateways.
The integration asserts durable row counts and synthetic effects after session
reconnection, principal isolation, concurrent reservations and approval expiry.
`npm run test:agent-gateway-db` verifies pre-commit rollback, uniqueness under
independent TCP connections and expiry during a uniqueness wait.
`bash tests/run-gateway-outage-postgres.sh` verifies an ambiguous committed
reservation is retained across restart with no automatic retry and zero
unconfirmed effects. An uncertain committed reservation is deliberately
consumed, not released automatically. The ledger is not an outcome state machine;
a real deployment would require operator reconciliation before retrying an
uncertain external action.
