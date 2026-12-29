# Mock guest adapter: local proof, hosted readiness HOLD

Separate development candidate, rebased and retested on canonical 2914829 after the typed workflow, release/Decision and outage evidence merges. Nothing
provisioned, hosted, published or applied to a remote database. The existing
local MCP endpoint and loopback-only restrictions are unchanged. No model,
client files, live integrations, third-party actions or real human approval.
Autonomous model diagnostic results remain unchanged.

## Ordinary guest walkthrough

A visitor opens /guest and chooses one of three **fixed fictional** scenarios.
Inventory and maintenance have server-defined simulated ACCEPT; quality has
simulated rejection. The visitor cannot author parameters, destinations, tool
names, URLs or approval tokens. The typed workflow produces the exact mock
proposal, fixed simulated review, durable reservation and signed receipt for
the accepted internal mock action. Rejected quality produces ABORTED and zero
mock effects. Repeating the same session+scenario returns REPLAY without
re-execution. Browser displays plain-language proposed action, simulated review, and result;
receipt, public key and audit states sit in a separate technical disclosure.
The page discloses persistent fictional records, opaque IDs and audit evidence.
Local tests independently verify signatures. The browser
is not asserting an authenticated human review or real execution.

## Boundaries and local measurements

- Only /guest, /guest/run and process-only /health; raw MCP, approval and audit
  endpoints return 404. POST permits the canonical one-field scenario JSON
  body, maximum 256 bytes, exact configured Host and same Origin, signed unpredictable one-hour
  session cookie (HttpOnly, Secure, SameSite Strict). No JS bearer or user
  identity fields. No custom text, uploads or network transport.
  Host must appear exactly once and match the configured external host, including
  port where applicable. Forwarded and X-Forwarded-* values never determine
  authority. A hosted reverse proxy must preserve that Host and restrict direct
  access to the service; no actual proxy configuration has been verified.
- Single Node instance: at most four active admitted workflows, 32 sockets,
  120 requests/minute process-wide, request/header limits. Durable UTC daily
  admissions max 100 across runtime instances, atomic DB counter+unique
  workflow/guest-scenario admission. A second persistent singleton budget caps
  lifetime admitted runs at 1,000 across days; new admissions also stop once
  database size is at or above 150 MiB. Global budget lock serializes admission.
  This is a conservative checkpoint, not a guaranteed provider billing cap or
  a hard disk limit between admissions. There is no automatic cleanup/reset,
  deletion of replay rows, or revival of previously accepted keys. When full,
  stop admission and retain static proof. Any future archival/privacy lifecycle
  needs independent review and must preserve replay tombstones.
  Replay, quota, unavailable and uncertain
  outcomes explicitly stop; no automatic retry. Deleting cookies can generate
  new guest IDs but cannot evade the global admission cap. Single-instance
  ingress/concurrency bounds are not distributed DDoS protection.
- Separate `mock_guest_private` schema + NOLOGIN owner and runtime roles.
  Runtime is explicitly granted only the four named scoped admission/reservation/journal functions;
  no raw ledger or broad table read/write access, no existing gateway role.
  Server-created guest and workflow IDs bound every reservation/read/append.
  Scope test proves another guest cannot read, append to or reserve against
  a workflow. Only trusted server calls procedures; a compromised server or
  DB login can supply arbitrary known IDs and fabricate audit append events.
  Privileged DB owner/admin can rewrite/truncate; hash chain is not externally
  anchored. Signed receipts verify separately. No exactly-once downstream effect.
- TLS adapter requires non-loopback connection string, no URI query overrides,
  explicit CA, rejectUnauthorized=true, bounded pool/timeouts. Startup role
  assertion confirms only expected four guest functions and membership, rejects
  extra/admin roles, replication/bypass/superuser/create privileges, direct table
  or column grants across guest/day/budget and legacy ledger/journal schemas,
  unexpected functions and legacy function execute. Native tests injected and
  revoked representative mismatches; actual hosted role remains unverified.
  Only local role
  checks and invalid-configuration rejection tested. Actual hosted TLS, role,
  credentials, migrations and cross-origin environment remain unverified.
- Actual Chromium clicked inventory, quality and repeat, showing VERIFIED,
  ABORTED and REPLAY; browser cookie held HTTP-only, no JS-readable credential.
  Native PG/HTTP verified distinct sessions, wrong guest denied, no direct
  journal/ledger table access, signatures, 4 concurrent successful / 2 busy,
  unavailable admission without new row, and exact 100 global daily admission
  cap under parallel requests, retained-budget exhaustion with replay still denied,
  exact Host rejection even with matching forwarded header, and startup grant
  mismatch rejection. Native suite 11/11 TAP (10 named cases plus wrapper);
  core 260/260, ESLint PASS. No hosted actions taken.

## Free-only hosting recommendation

Keep static portfolio, case studies and receipt verifier accessible. This local
result does not justify live hosting yet. Render's free Node tier sleeps after
15 minutes and may wake in roughly one minute; its temporary disk is not a
replay ledger. Free Render Postgres expires after 30 days; unsuitable for
ongoing replay durability. Supabase Free is a potential isolated staging PG but
can pause; validate actual account, quotas, CA, dedicated role/function scope,
migration/rollback, outage recovery and no-card/no-charge state first. Do not
use any existing broad service key, production database or the same account's
unreviewed project. Do not add a payment card, paid model, paid tier or artificial
keepalive. No public launcher or deployment command added. Hosted readiness
remains HOLD until independently verified isolated staging is authorized.
Cold start/unavailable must be explicitly labelled; static proof remains valid.

Official documentation: https://render.com/docs/free ;
https://supabase.com/kb/faqs/platform/free-postgres-for-side-projects ;
https://developers.cloudflare.com/pages/functions/pricing/ .

## Reproduction (local only)

With Node 24, npm ci, disposable native PG, Python Playwright and compatible
Chromium, run:
```sh
AGENT_GATEWAY_TEST_CHROMIUM=/path/to/chromium bash tests/run-mock-guest-host-postgres.sh
```
Uses existing shared disposable-postgres runner. PG_BIN_DIR and PG_SHARE_DIR
may be set for custom binaries. See actual native-verification.log.
