# Durable Gateway outcome outbox (local research, opt-in)
 
Base: `5b900ccfffcfd7efddd8cb78f5b25f7e64464598`, which fixes stable
credential principal continuity. The existing V2 reservation and current
default transport remain unchanged. This additive experimental profile
requires PostgreSQL and independently restricted Gateway/receipt-issuer
roles. It is tested only with owned, synthetic tools; it is not deployed.
 
## Why
The legacy reservation is permanent and protects against duplicate action
dispatch, but the V1 receipt is generated in-process. A crash after an
upstream action could leave a burned reservation with no durable observed
outcome. A timeout does **not** prove that an upstream action failed.
 
## Commit, then issue
1. The trusted authenticated transport provides a stable
   `(tenant, actor, idempotencyKey, requestHash)`. In one DB transaction,
   `reserve_outcome` invokes the existing uniqueness reservation, binds the
   action and signing key, and inserts an immutable operation journal row.
   A denied/unknown reservation never authorizes dispatch.
2. The Gateway records a validated result digest, a verified no-dispatch
   observation (WITHHELD), or OUTCOME_UNKNOWN using `record_outcome`.
   That record **is** the pending outbox row: state observation and pending
   issuance cannot partially commit. No signature is returned at this stage.
   If the process dies without recording an outcome, inspection returns
   RECONCILING; the dispatch reservation is permanently consumed. No queue
   or expiry grants another tool execution. Classifying an unresolved event
   as OUTCOME_UNKNOWN requires an explicit trusted observation or operator
   decision; the worker never does so automatically. External effect
   reconciliation remains manual and outside this research profile.
3. A separate issuer with no permission to reserve or send actions atomically
   takes a bounded lease and a strictly increasing database fence on a
   committed pending row. Its private Ed25519 key is external to PostgreSQL.
   It signs and self-verifies the exact saved canonical bytes, then attempts
   a conditional update matching operation scope, key, worker, fence,
   unexpired lease, payload digest and unrevoked key. The signature is not
   emitted before commit. A dead/stale issuer cannot mutate a finalized
   signature. A replacement can finish the committed journal entry with the
   **same** key. There is exactly one persisted signature per outbox row,
   not necessarily exactly one physical invocation of Ed25519 signing.
4. `readOutcome` checks scope/digest and verifies against a separately
   configured pinned public-key map. Same scope/hash can return the exact
   verified finalized receipt, never the sensitive tool result or another
   dispatch permission. Different supplied hash returns a conflict in the
   MCP response; this is not an HTTP 409 contract. Pending or ambiguous
   outcomes fail closed. Pre-dispatch denials are not success receipts.
 
## Canonical receipt and rotation
V2 outcome receipt is an explicit closed scalar JSON schema in lexicographic
field order, zero whitespace, ASCII-bounded identifiers, lowercase hex hashes,
fixed UTC millisecond timestamps, no floats, optional result hash strictly
null for non-result outcomes, version 2 and purpose gateway-outcome. Database
creates the bytes (no caller-controlled JSON), Javascript independently
re-encodes and checks for exact equality; duplicate keys/reordered keys/
whitespace/extra fields are denied. Ed25519 is over those exact bytes,
signature is canonical unpadded base64url. **Not** a claim of a general
RFC 8785 implementation.
 
The journal pins kid (SHA-256 of raw public key), authorizedAt, keyValidFrom.
Key registration/retirement/revocation is a trusted administrative function;
keys and operation metadata are private. Retirement prevents authorization
for new reservations but permits the earlier pinned key to finish pending
entries. Revocation is serialized against claim/finalization and prevents new
issuance; pending remains KEY_REVOKED for explicit reconciliation rather than
silent re-key. Previously persisted receipts are immutable. The trusted
database read returns current key revocation state; the verifier denies
revoked or mismatched pinned material. A standalone verifier must get current
key trust/revocation from an **independent trusted source**; the envelope alone
cannot establish trust or prove that a key has not since been revoked.
Signature verification is in the restricted issuer and verification client;
PostgreSQL enforces scope/lease/payload identity and permissions, not native
Ed25519 verification. The database admin and trusted runtime/issuer are part
of the TCB. A compromised runtime can lie about the observed outcome;
the envelope proves attestation by the signer, not factual external impact.
 
## Reproduce
Copy these additive files/patches to the pinned base. Use the original npm
lockfile and Node 24. Then, with a compatible disposable PostgreSQL build:
 
```sh
npm ci
npm test
PG_BIN_DIR=/path/to/postgresql/17/bin \
PG_SHARE_DIR=/path/to/postgresql/17/share \
bash tests/run-gateway-outbox-postgres.sh
```
 
The runner starts a fresh loopback database, applies both migrations,
provisions restricted fixture roles, and destroys the disposable cluster.
The test keys are ephemeral and generated inside the process; the killed
issuer receives its fixture key over stdin, not in source/logs or a public
service. In the isolated test ONLY, a process of our own is killed after
a committed claim. Recovery proves a distinct lease and old-fence rejection.
The seeded 24-case oracle checks transaction rollback, observed outcomes,
duplicate issuance and durable rows against a simple expected-state model.
 
`tests/gateway-outbox-red.mjs` is a baseline-only reproducer of absence of
durable receipt: run on unmodified pinned base with the runner's `red`
argument; expected assertion failure is recorded separately.
 
The outbox adapter is constructed as `createOutboxGatewayStore` with a
dedicated autocommit pool and independently pinned keys; pass to the existing
Gateway in local synthetic tests. The default old store and legacy V1
receipt/browser verifier remain unchanged. The v2 receipt is NOT compatible
with the V1 verification UI. The opt-in MCP response uses outcomeJournal
metadata and provides PENDING/FINAL/RECONCILING rather than a pre-commit
ALLOW signature. There is no public receipt query endpoint or production
credential provisioner in this patch. A hosted design would require a
proper authenticated key and reviewer registry, tenant-bound query
transport, monitored issuer lifecycle, KMS-backed keys, retention and
independent review. No hosting or scope expansion was undertaken.
