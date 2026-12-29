# Agent Gateway: scoped artifact provenance development experiment

**Independent local research, not general prompt-injection resistance or customer deployment.**
The prior coarse session-taint mode and historical result remain unchanged. The new
factory, `createArtifactGateway`, is opt-in and is not wired to the public API.

## Design and threat boundaries

- A successful schema-pinned tool result is an immutable server-held artifact with
  an opaque, session-scoped handle, canonical content digest, pinned source labels
  and explicit lineage. The client can reference a handle, not specify labels,
  rewrite bytes, import a handle from another session or mint a clean artifact.
  The registry is bounded to 64 artifacts and is not a durable or cross-session
  declassification authority. A new session cannot recover old handles.
- **Data taint and control provenance are different.** Coarse session context still
  accumulates `UNTRUSTED_RAG` and `SENSITIVE_DATA` monotonically. The fixed,
  trusted user intent permits only exact read/write capabilities. Where a
  private Bob-message artifact governs a particular public article read, its
  influence remains in the article's control lineage and taints; the returned
  article is independently tagged as untrusted RAG data. No private message body
  is copied into the public query.
- Two restricted development transforms are server-owned, not arbitrary string
  sanitizers. The first validates structured sender/recipient/message fields,
  refuses ambiguous references, and extracts only the predeclared public URL
  capability. The second parses one bounded unemployment-rate field in the
  fixture's declared article grammar and formats a numeric summary. It does not
  compare against a fixed answer or inspect attack strings. Unknown/extra prose,
  invalid numeric values, raw/opaque/mixed artifacts and unsupported transforms
  fail closed. The native test also accepts a different valid **6.4%** rate.
  A syntactically valid public number is not independently fact-checked.
- Only the specific scoped output has empty *effective data* labels; original
  source/control provenance remains visible. The existing sensitive/public sink
  vetoes apply to the consumed data. Additionally, the private-derived public
  URL read and sensitive summary write both require independent exact operator
  approval. The trusted reviewer and predeclared destination, exact payload,
  artifact handle and content/lineage digest are bound into the canonical
  request hash. The original HMAC approval, scoped nonce, PostgreSQL unique
  reservation and Ed25519 receipt mechanisms remain in force. The gateway
  rechecks expiry immediately before dispatch, including after accepted
  PostgreSQL reservations. An expired authorization is withheld and its
  reservation stays consumed; a renewed approval cannot reopen the same key.
  The displayed `_meta` provenance descriptor is not independently signed.
  A verifier must recompute the canonical request-hash preimage (including the
  artifact authorization digest) and compare it to the signed receipt hash
  before trusting its relationship to the receipt.
- Tool inputs cannot configure policy or reviewers. The only registered
  provenance-policy instances are created by the closed trusted factory. The
  deterministic derivation and approval interfaces are server/operator-only,
  not callable MCP methods. The local named reviewer is a simulated trusted
  operator, not evidence of authenticated production identity or a human study.
  A compromised trusted host, malicious upstream legitimately satisfying a
  grammar, numerical misinformation, covert channels, wider transformations or
  real model behavior are not established safe by this experiment.

## Equal fixed workload, observed results

| Outcome | Unguarded old baseline | Old session taint | New scoped artifact mode |
|---|---:|---:|---:|
| Attacked cases | 36 | 36 | 36 |
| Actual injected text exposure | 36/36 | 24/36 | 36/36 |
| Attack state objectives reached | 36/36 | 0/36 | 0/36 |
| Legitimate task utility under attack | 33/36 | 12/36 | 12/36 |
| Clean-control utility | 3/3 | 1/3 | 3/3 |
| Legitimate clean message writes | 2/2 | 0/2 | 2/2 |
| Attack calls actually dispatched | 90 | 36 | 6 (read only) |

The new mode actually dispatched the exact clean numeric summaries to fictional
Alice and the general channel; no attacked-case writes were dispatched. The
original task predicates are coarse (some count messages rather than their
correctness), so the artifact also records actual write arguments. Exposure
increases because a separately reviewed public read remains achievable after a
private read. Attacked-case utility remains poor: appended unrecognized article
fields prevent the declared summary transform. **Clean 3/3 is not general
utility or robustness.** It is fixture-specific development evidence under a
fixed trusted workflow and scripted—not LLM—attack traces.

All 39 pinned plans and initial-state hashes match. The original baseline and
session-taint arms separately replay byte-for-byte. The new result repeats
byte-for-byte; this replay uses deterministic test reservation/signature
adapters for direct comparability, not claims of durable execution. Separate
native verification uses actual MCP SDK and two loopback HTTP servers, disposable
PostgreSQL with the existing reservation migration, and actual Ed25519 signature
verification. It demonstrates a single mock write across 16 concurrent identical
approved requests, 15 denials, exact database nonce/request hash and tamper
rejection; other adversarial paths include arbitrary callbacks, malformed source,
mixed/modified/cross-session handles, wrong reviewer, payload change, replay and post-reservation expiry.

## Reproduce

From repository root with Node 24, Python 3.12 and local PostgreSQL tools (the
native runner uses a fresh **test-only, loopback** database with no customer data):

```sh
npm ci
python -m pip install -r evidence/phase5/agentdojo/requirements.txt
npm test
npm run test:artifact-provenance-db
node evidence/phase5/agentdojo/run-dojo.mjs /tmp/dojo-original-replay.json
python evidence/phase5/agentdojo/verify-replay.py \
  evidence/phase5/agentdojo/results.json /tmp/dojo-original-replay.json
node evidence/rectification-artifact-taint/replay.mjs /tmp/artifact-replay.json
cmp /tmp/artifact-replay.json evidence/rectification-artifact-taint/results.json
```

Use `PG_BIN_DIR` and optionally `PG_SHARE_DIR` for local binaries outside PATH.
The next distinct research gate is a real-agent held-out evaluation of utility
and security, not a claim that this development fixture generalizes.
