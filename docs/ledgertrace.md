# LedgerTrace — usage billing reconciliation

**What problem does it solve?** Retries after lost network acknowledgments can charge a customer twice. Floating-point money calculation can produce cent discrepancies. A later credit must also preserve the original record. LedgerTrace takes usage events and account invoice totals, computes integer cents using BigInt intermediates, deduplicates retries by account/event ID, and appends referenced adjustments rather than editing history.

**Server contract:** `run({events,invoices})` with events of shape `{accountId,eventId,type:"usage",quantity,unitPriceCents}` or `{accountId,eventId,type:"adjustment",deltaCents,referenceId}`; invoices `{accountId,totalCents}`. Quantities positive integer, price nonnegative integer cents, adjustment signed nonzero cents with earlier same-account usage reference. Strict field schema, safe integer bounds on products and balances. Same ID and exact same normalized payload yields original receipt; same ID with changed payload rejects. Currency fixed to cents with no FX/tax/rounding policy. Adjustment authority and credit caps are outside this prototype.

**Evidence:** Each account has a separate SHA-256 chain over unambiguous pipe-separated strict ID/integer fields: version, previous hash, sequence number, account, event, type, quantity, unit price, delta, reference, and closing balance. Verification checks sequence, uniqueness, recalculated deltas, adjustment references, balance and trusted stored head. Hash chain alone cannot detect a privileged attacker rewriting and rehashing the entire stream, nor prove completeness without independently anchored head. Host service receipt signing is a separate control. Invoice reconciliation explicitly identifies every discrepancy and missing account invoice.

## Default fixture
32 retries of the same 121×19-cent event, one 10×150-cent event, −299-cent adjustment, and one other-account 3×50-cent event. Four accepted, 31 duplicates, zero rejected. A totals 3,500 cents against 3,500 billed; B totals 150 against 151 billed. REVIEW; mismatch of precisely 1 cent. A per-process concurrent test verifies 32 simultaneous attempts yield one acceptance, 31 duplicates. An independent SQLite analogue exercises eight threads and separate connections with WAL/BEGIN IMMEDIATE, reopening the persistent DB, detecting a changed-payload conflict and preserving one row. This is **not** a Postgres/Supabase verification.

## Test
```
node --test tests/ledgertrace.test.mjs
python tests/ledgertrace_sqlite.py
```

## Proposed production persistence
`migrations/ledgertrace.sql` defines RLS-enabled account/event tables, unique account/event and account/sequence, service-only append RPC security-definer function with empty search path. A per-account row lock serializes duplicate check, verification of reference, digest creation, insert and advancing state; errors roll back transaction. No direct event UPDATE/DELETE grants. The RPC accepts tenant/account only from trusted authorized server middleware (not user request). SQL implementation uses SHA-256 matching JS canonical format and numeric intermediate arithmetic. Not applied or tested on a PostgreSQL server here; verify clean migration, privilege confinement, transaction rollback, cross-process races and hash vectors before enabling. The current demo is isolated memory per request, not persistent. For production add independent reconciliation ingestion, signed anchored heads, authenticated account boundaries, explicit authorized credit policies, invoice periods and lifecycle, tax/FX, key rotation and retention.

## Deployed database verification (28 Dec 2026)
The proposed migration is now applied. A real PostgreSQL transaction invoked append, retried the same ID, and added an adjustment; the resulting account contained two unique events, two distinct hashes, sequence 2 and balance 250 cents. QA transaction rolled back. Public website engine remains isolated per request; authenticated persistent customer ledger execution is not enabled.
