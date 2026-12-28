# MCP-Firewall — server-side authorization research prototype

**Problem:** an AI agent reads untrusted retrieved instructions and attempts a sensitive action or sends information to an unexpected URL. The firewall is a deterministic boundary before a tool adapter, not an LLM-based judge.

**Flow:** authenticated server context → cumulative source labels → exact tool allowlist and parameter schema → sink classification → HMAC-scoped human approval if required → atomic replay store → simulated decision. No actual tool is invoked by this app. The labels are assigned by trusted ingestion middleware, never supplied by a public caller. The exported `propagateTaint` helper only accumulates source labels; no implicit declassification.

The exported `authorize(request,ctx,token)` receives `ctx.identity` (tenant, actor, allowedTools, taints), `ctx.approvalKey` (server-held secret at least 32 bytes), `ctx.consumeNonce({tenant,nonce,expiresAt})` (atomic durable reservation returns true once), and optional trusted `ctx.now` seconds for tests. The authenticated human approval service alone calls `issueApproval`, binds exact action and canonical request SHA-256 to tenant, actor, ruleset, expiry, and nonce; cryptographic verification uses WebCrypto HMAC SHA-256. No public endpoint may issue this token simply because a caller claims approval. Store nonce uniqueness (tenant,nonce) in a database transaction; retain rows until expiry; service role access only. Fail closed on DB failure. Audit storage/signing is the host service responsibility, distinct from approval signatures; do not claim immutable ledger merely because tokens are signed.

Default run() uses nine authored bundled scenarios, ephemeral private key and in-memory nonce store; returns three allowed, five denied, one review. A custom request without trusted server context always denies. 32 same-token parallel attempts in an in-process test result in exactly one allow; durable cross-instance races must be independently tested before promoting to real tool execution. Supported example tool templates are fixed: catalog read, parameterized SQL read, internal report simulation.

## Run
```
node --test tests/mcp-firewall.test.mjs
node --input-type=module -e "import {run} from './apps/mcp-firewall.mjs'; console.log(await run())"
```

## Production gaps
This is not a network MCP proxy, OAuth implementation, SQL parser, or real data-loss-prevention product. It requires a validated authenticated transport, secure secret rotation, protected source and sink classifications, durable transactional replay state, least-privilege downstream credentials and auditing. Network code must enforce redirect, DNS rebinding and egress restrictions independently; exact static URL strings in this app are only a narrow example. Token approves a mock report ID and destination, not arbitrary generated report contents; real report approval must bind immutable content and destination. Avoid attaching approval tokens, credentials or raw sensitive payloads to audit logs.

Reference: official [MCP Security Best Practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices) (token audience checks, trust boundaries, SSRF).

## Platform database (28 Dec 2026)
The shared platform now has server-only HMAC receipts and a unique nonce table in Supabase. The public firewall runs fictional cases and denies untrusted custom requests. Actual authenticated tool transport, token issuance, and multi-instance replay proof remain future work.
