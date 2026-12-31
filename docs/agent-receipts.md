# Agent Gateway receipt verification

The action receipt is a bounded research artifact, not a statement of external
customer operation or regulatory compliance.

## Signing and trust

`createReceiptSigner(privateKey)` in `apps/agent-receipt.mjs` accepts a
server-controlled Ed25519 private KeyObject or PKCS#8 PEM. A missing or wrong
algorithm fails closed. It never generates a substitute production key.
`createEphemeralReceiptSigner()` is explicitly for isolated local research.
No private key is committed or returned by an API. An operator must provide a
protected, provisioned key for a durable deployment. An optional local registry
(AGENT_GATEWAY_KEY_REGISTRY JSON, schema below) now adds a fail-closed
key lifecycle around issuance. External secure key storage, trust registry
authentication/distribution, and independent timestamps remain future work.

### Local lifecycle contract (operator-supplied public metadata)

The following is a configuration shape, not a provisioned key or live claim.
AGENT_GATEWAY_KEY_REGISTRY contains a JSON object {"v":1,"keys":[...]}.
Every row contains algorithm, keyId and publicKey from
signer.publicKey(), plus state (PENDING, ACTIVE, VERIFY_ONLY,
or REVOKED), notBefore and notAfter (canonical UTC millisecond
timestamps), and retiredAt (timestamp for VERIFY_ONLY, otherwise null
unless revoking a previously retired key).

A snapshot must have exactly one active key and no duplicate/mismatched
fingerprints. The configured private key must match that active public key.
The local launcher checks its validity interval at startup and every signing
operation; issuance also bounds the receipt's timestamp relative to the
server clock. New public keys can be published as pending before changing
the active key. Rotate by preparing a new trusted snapshot with the old
key marked verify-only and a retirement timestamp, then restarting the
local signer with the new private key. An expired active key cannot sign.
Do not reuse or publish revoked private material.

verifyLifecycleReceipt(envelope, snapshot) verifies using an explicitly
trusted operator snapshot. It accepts historical verify-only receipts only
within their key's declared interval and rejects revoked material even for
historical receipts. A signature's embedded time is not a trusted independent
timestamp; the helper explicitly returns trustedTimestamp: false on
success. This helper does not fetch key material from an untrusted receipt,
does not provide external checkpoint anchoring, and does not authenticate
the operator's snapshot itself. No public verifier behavior or key endpoint
has been changed. Without the optional registry, the existing local
single-key behavior remains unchanged.

Reproduce the local lifecycle tests with:
node --test tests/receipt-key-lifecycle.test.mjs tests/agent-receipt.test.mjs.
These generate isolated ephemeral test keys; no real key is rotated.

Each signature signs the exact UTF-8 bytes of a closed, sorted, scalar-JSON
receipt. The envelope is:

- `algorithm`: Ed25519.
- `keyId`: lowercase hex SHA-256 fingerprint of the raw 32-byte public key.
- `receiptJson`: canonical JSON string (not an object whose serialization might
  differ).
- `signature`: canonical unpadded base64url encoding of the 64-byte signature.

Signed fields: version, tenant, actor and tool action, exact request hash,
ALLOW/REVIEW/DENY, result hash if available, nonce and idempotency identifier
if applicable, and UTC timestamp. Do not insert raw parameters, response bodies,
approval tokens, private keys, or customer secrets. Nonces and idempotency
identifiers must be opaque non-secret IDs; application code should hash them
if they could disclose sensitive values. An ALLOW can have a null result hash
if dispatch outcome is unavailable; it is not proof that the operation
completed. A blocked decision cannot contain a result hash.

`signer.publicKey()` returns algorithm, key ID and raw public key only. A
same-origin public key endpoint must expose only this public material. The
browser compares the key fingerprint and envelope key ID, verifies the exact
original bytes with native Web Crypto Ed25519, then parses and validates
the canonical schema. It does not trust envelope-provided keys. It rejects
malformed or duplicate-key/noncanonical JSON even if a signature is valid.

## Browser instruments

The static verifier lives at `web/agent-gateway/verify/`, served under
`/frontier/agent-gateway/verify/`. Select the configured same-origin key to
verify an actual Gateway envelope. The browser retrieves its public key from
`GET /api/frontier/v1/agent-gateway/public-key` and does not fall back to an
unrelated key if unavailable. Same-origin trust depends on authenticated site
delivery. An independently obtained public key fingerprint is required for
stronger trust in a production setting.

The default sample is a recorded local synthetic MCP action receipt, signed by a
local ephemeral key that was not saved, with its public key pinned in the
browser code. It is explicitly not evidence of live tool execution. Anyone
can independently verify the saved signature and exact canonical bytes.
The separate live trust source never substitutes this historical public key.

Verification does not transmit pasted receipt data. It requires a secure
context (HTTPS or localhost) and a browser supporting Ed25519 Web Crypto.
Unsupported algorithms, unavailable keys, wrong keys, malformed envelopes
and single-character changes fail closed; no custom cryptographic fallback
is presented as equivalent to native Web Crypto.

## Independent reproduction

Run `node --test tests/agent-receipt.test.mjs`. For real browser verification,
install Python Playwright and an Ed25519-capable Chromium, then run:

```sh
CHROMIUM_PATH=/path/to/chromium python evidence/phase5/verify-browser-receipts.py
```

The browser harness is isolated, loopback-only and uses a separate ephemeral
test signer. It verifies the pinned historical sample, changes exactly one
character while retaining signature and receipt JSON validity, checks a
same-origin test key, and verifies wrong-key rejection at 390×844 and 1440×900.
No external tool calls or production key issuance occur. The application
integration must separately verify envelopes generated by the actual
Gateway path.

Phase 5 integration replaced the illustrative default with the actual local signed synthetic report
receipt captured by the official SDK HTTP test. The public key is pinned in verify.mjs and the signed
canonical receipt is in historical-receipt.json; the ephemeral private key was not retained.
