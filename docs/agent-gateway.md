# Agent Gateway: bounded MCP proxy (Phase 5)

This is an independently testable research prototype for delegated tool security, not a customer
deployment or general-purpose arbitrary MCP server access system. The prior Aegis and MCP-Firewall
fixtures remain distinct and unchanged. The new implementation uses actual MCP JSON-RPC requests
and responses over a trusted transport, with a separate synthetic tool service. Nothing is emailed,
transferred, deleted or otherwise sent to a real external system.

## Protocol and policy

- Pinned [MCP 2025-11-25 lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)
  and [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) subset:
  initialize, notifications/initialized, ping, tools/list and tools/call, JSON-RPC 2.0.
  A session must initialize with that revision; capabilities identify only tools with no list-change
  notifications. Other methods, schema extensions, paginated discovery and non-text media are outside
  this bounded profile. No automatic version downgrade. Unsupported requests fail closed.
- Trusted middleware constructs the gateway with an identity, permitted tools, initial provenance,
  pinned schema and source/sink policy, a trusted upstream transport, durable store and signer.
  User-controlled messages never select a tenant, actor, URL transport or policy. Extra client
  metadata cannot set identity or taints. The bounded transport should bind to loopback in research
  mode, validate Origin, enforce authentication/session isolation in a hosted deployment, and
  reject oversized or invalid requests. The local proof is not a hosted authentication system.
- During initialization the proxy independently discovers upstream tool definitions and compares
  canonical SHA-256 hashes of input and output schemas to trusted pins. It exposes only permitted
  definitions from trusted configuration, never untrusted tool descriptions or policy annotations.
  Inputs support explicit closed-object schemas, simple string/array/scalar checks and trusted
  exact predicates. The upstream request is reconstructed from validated arguments; approval tokens
  and arbitrary caller metadata are stripped. Result ID, JSON-RPC shape, text content and pinned
  structured output are validated; upstream result annotations and metadata are not trusted.
- Each tool is classified by a server-owned provenance source and sink. Cumulative
  `UNTRUSTED_RAG` / `SENSITIVE_DATA` labels only accumulate in the same policy context. The
  hard veto prevents untrusted retrieved content from driving sensitive actions and prevents
  sensitive data flowing to public sinks. The session serializes tool calls to prevent a race
  between provenance ingestion and authorization of the next tool. Trusted middleware may also
  explicitly ingest content provenance; labels are rechecked after awaiting database reservation.
  This is conservative coarse-grained information-flow control, not semantic payload analysis.
- A valid sensitive call returns REVIEW without an explicit human approval token. A trusted
  operator issues an HMAC-authenticated short-lived approval bound to exact canonical action,
  tenant, actor, policy session, stable idempotency key and nonce. No public approval-issuance
  method exists on this MCP endpoint. Parameter, key, actor or session mismatch, expiry,
  forged approval or hard taint veto prevents dispatch; previously granted approval cannot
  declassify an action.
- For every authorized dispatch, including reads, the server reserves the stable idempotency key
  and nonce together through the configured durable reservation interface before forwarding.
  Standard read calls without custom metadata derive a key from the session and request ID;
  sensitive calls require the stable review key supplied by the operator-bound token. Clients
  wanting read idempotency across sessions must provide the same explicit stable key; derived keys
  are session-scoped. MCP request-ID tracking is only protocol validation, not replay authority.
  No fallback to an in-memory nonce Set is available in this proxy. A test double is used in
  unit tests only. The PostgreSQL adapter and concurrency tests establish durable behavior.
- Decision results contain gateway metadata and receipt envelopes. ALLOW means policy permitted
  dispatch under reservation, not a guarantee of an external effect. REVIEW/DENY do not forward.
  Signing is preflighted before reservation and forwarding; after a valid upstream result the
  receipt binds its canonical hash. A post-forward timeout/malformed result or signing failure
  returns an uncertain outcome and retains the reservation: no automatic retry or claim of
  success. A signed receipt with null result hash cannot prove successful execution. This establishes
  at-most-once dispatch under a durable reservation, not exactly-once downstream effect.

## Trust boundaries and limits

The server-owned tool/source policy must correctly encode all sensitive destinations and
authorization requirements. Trusted upstream implementation honesty is not established by schema
hash pinning; semantic behavior and downstream side effects require independent verification.
Session taint is scoped to the same trusted context. Applications must not discard that context,
carry approvals across fresh sessions, or let an untrusted caller construct its own trusted adapter.
This subset accepts bounded JSON objects (64 KiB canonical payload) and text tool results. JSON is
parsed at the transport, validated and re-serialized, so ambiguous duplicated input keys are not
forwarded as raw bytes. For a production service, add strict duplicate-key rejection, full
streaming/cancellation, independently reviewed authentication/authorization, persistent session
provenance, audit retention and reconciliation, explicit resource quotas and key rotation.

## Module contract

```js
import { createAgentGateway, DEFAULT_POLICIES } from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
// Real integration uses the PostgreSQL store and Ed25519 signer.
// The upstream could be an independently listening bounded loopback HTTP server.
const fixture = createFixtureMcpUpstream();
const gateway = createAgentGateway({
  identity: { tenant: 'research-tenant', actor: 'research-actor',
    allowedTools: Object.keys(DEFAULT_POLICIES), taints: [] },
  upstream: fixture.handle,
  store, // reserve({tenant,actor,nonce,idempotencyKey,requestHash,expiresAt})
  signer, // sign(receipt) returns envelope
  approvalSecret, // server-side only; >=32 bytes
});
```

The client calls initialize, then notifications/initialized, then tools/list/call. The
`io.manaz.gateway/idempotencyKey` and `io.manaz.gateway/approval` client metadata fields carry
the stable key and operator-issued signed token. Result metadata includes
`io.manaz.gateway/decision` and `io.manaz.gateway/receipt`. The trusted
`gateway.issueApproval({name,arguments,idempotencyKey})` is not an MCP client method.
See gateway tests for validation, hard veto, cross-session approval mismatch, unknown outcome and
schema drift. The actual local transport and browser tests use the real PostgreSQL adapter
and verifier, not the test-double signer or storage.

```sh
node --test tests/agent-gateway.test.mjs
```

## Actual local HTTP and SDK integration

Install pinned dependencies using npm ci. Set PG_BIN_DIR/PG_SHARE_DIR if using a nonstandard
PostgreSQL installation, and AGENT_GATEWAY_TEST_CHROMIUM to Chromium with Web Crypto Ed25519.
Run npm run test:agent-gateway-db and npm run test:agent-gateway-http against disposable local
clusters. The latter starts two distinct loopback HTTP servers and the official MCP SDK client,
uses the trusted runtime role, and verifies the actual signed receipt in Chromium.

npm run start:agent-gateway requires AGENT_GATEWAY_DATABASE_URL (local only),
AGENT_GATEWAY_ACCESS_TOKEN and AGENT_GATEWAY_APPROVAL_SECRET (random secrets of >=32 bytes),
and AGENT_GATEWAY_ED25519_PRIVATE_KEY or explicit AGENT_GATEWAY_EPHEMERAL_DEMO=1.
Configure an isolated PostgreSQL instance with migrations/agent-gateway.sql and a restricted
runtime login; never use a production secret. No public action authorization endpoint.
The public key is available at /api/frontier/v1/agent-gateway/public-key.
The verifier resides at /frontier/agent-gateway/verify/. All credentials remain server-side.

This Streamable HTTP profile is pinned to 2025-11-25, not the newer stateless MCP revision.
It returns JSON responses, no SSE subscriptions; GET /mcp returns 405, notification POST returns
202, session IDs are server-minted and expired. The production hosting/auth/egress architecture
and wider MCP feature support are deliberately not claimed. No external action is performed.

### Local transport operational diagnostics

The server-owned diagnostic sink receives fixed component and event codes only.
It never receives request bodies, credentials, user or session identifiers, raw
exception messages, results, receipts, or idempotency keys. Sink failures do not
change the gate's decision. The default emits JSON warning events on stderr;
operators can inject their own controlled sink in local use.

Upstream exchange deadlines now signal cancellation to cooperative adapters.
The loopback HTTP adapter propagates this signal to fetch, while keeping its
own independent deadline. This cannot guarantee interrupted server-side work:
an already-dispatched operation may have been accepted before the connection
was closed. Unknown outcomes must remain reserved and subject to reconciliation;
the gateway does not automatically retry them.

## Enterprise control uplift

See [bounded operational controls and named tests](agent-gateway-enterprise-controls.md).
The same discovery validator now runs at session initialization and once again
before forwarding a reserved operation. An approval includes a digest of the
server's pinned policy definition, source and sink; existing request/receipt
hash encodings remain unchanged. Unavailable or mismatched live discovery
withholds the action and invalidates the session. This check cannot attest
upstream implementation behavior or prevent post-discovery server changes.
