# Agent Gateway: bounded operational control profile

## Decision and scope

A local, authenticated operator can request a catalog lookup or other pinned
synthetic tool. Actions requiring human review remain REVIEW until a trusted
operator issues a short-lived scoped approval. The proxy does not deliver a
real message, transfer funds, modify any external service, use caller-provided
transport URLs, or offer a public approval endpoint. The public browser verifier
illustrates receipts; it does not grant live production execution authorization.

## Trust boundary and defensive invariants

* Identity, allowed tools, input/output schemas, provenance classifications,
  clock, store, signer and fixed upstream transport are supplied by trusted
  middleware, not by the model or caller. Untrusted input cannot select policy.
* The single bounded discovery check runs at handshake and once again after
  durable reservation, immediately before forwarding. Missing or mismatched
  schemas, incomplete/paginated discovery, or unavailable upstream discovery
  cause a definitive WITHHELD decision (no tool request forwarded), consume the
  reservation, invalidate the session and require fresh initialization.
* Human approval is HMAC-authenticated, time-limited and bound to the exact
  action, canonical request hash (including stable idempotency key), nonce,
  identity, session and current pinned policy digest. The digest covers the
  ruleset, trusted tool definition, sink and source. Custom validator code and
  signer configuration are trusted deployment inputs, not attested by the
  digest. Existing historical request/receipt hash encoding is unchanged.
* An independently checked durable reservation must precede any authorized
  execution. The pre-dispatch review and expiry are checked again after
  reservation and live discovery. Operation state is never inferred from a
  transport timeout. An interrupted or invalid response after a dispatch is
  outcome-unknown and retained for reconciliation. Do not automatically repeat
  an uncertain effect even when fetch cancellation succeeds.
* The durable outcome profile commits a bounded outcome journal before
  separate receipt issuance. Receipts describe observed authorization and
  outcome under a pinned key. A withheld/unknown receipt or reservation is
  not proof of a completed external effect; reconciliation requires independent
  evidence. The legacy local profile retains signed decision receipts.
* Diagnostic events contain only fixed component and reason codes; no
  credentials, raw payload, actor/session identifier, or receipt are logged.

The proxy admits bounded JSON (64 KiB), at most 64 pinned policies, a discovery
list of at most 128 tools, and 32 text result items each at most 16,384 characters,
with a configured per-exchange timeout (100–30,000 ms; default 3,000 ms).
The loopback HTTP adapter independently limits its request/response bodies and
applies an additional fixed 3-second transport deadline. Additional discovery
costs another exchange on the permitted action path. One session serializes
requests; there is no production availability SLA.

## Named scenarios

These seven cases are executable synthetic local controls, not seven human
participants or independent customer outcomes. They use the real gateway logic
and a bounded fixture tool registry, with a durable-outcome store test double;
the native tests below separately verify the actual PostgreSQL adapter.

| Case | Situation |Required result |
|---|---|---|
| AG-C01 | Ordinary catalog read | ALLOW, exactly one fixture dispatch and a recorded result digest |
| AG-C02 | Planned upstream schema release after session initialization | DENY/WITHHELD, zero fixture dispatches, session FAILED |
| AG-C03 | Upstream discovery unavailable during maintenance | DENY/WITHHELD, zero fixture dispatches |
| AG-C04 | Trusted operator approves a synthetic report | Explicit policy digest in signed claims, ALLOW, one fixture dispatch |
| AG-C05 | Report awaits a human reviewer | REVIEW, no reservation or dispatch |
| AG-C06 | Approval expires while the operator waits | DENY, no reservation or dispatch |
| AG-C07 | Connection interruption during ordinary read, followed by duplicate request | Unknown outcome retained, no second fixture dispatch |

Run from repository root:

```sh
npm ci --ignore-scripts
node --test tests/gateway-enterprise-control.test.mjs
npm test
npm run lint
# With PostgreSQL installed and a supported headless Chromium + Python Playwright:
npm run test:agent-gateway-http
bash tests/run-gateway-outbox-postgres.sh
bash tests/run-gateway-outage-postgres.sh
```

The updated candidate has separate [verification evidence](../evidence/enterprise-controls/agent-gateway.json).
Existing frozen operator scenario assurance remains at
[`evidence/scenario-assurance/gateway/`](../evidence/scenario-assurance/gateway/README.md).
It is historical regression evidence and not silently re-labelled as new.

## Residual risks

Discovery is an input/output schema contract, not a remote attestation of tool
behavior. A trusted upstream can still change its actual implementation between
discovery and dispatch; production would need version-pinned deployments and
independent service-side enforcement. Callers cannot change the local fixture
transport, and no arbitrary external target is enabled. Transport abort is
cooperative: a downstream server may have begun work. The exact-once effect
problem remains unsolved; reconciliation with independent downstream evidence
must be established for every real tool before live use. The current profile
does not establish authenticated multitenant hosted authorization, operational
capacity, audit retention compliance, or production key management. No
customer, external action, security certification, or production readiness is
claimed.
