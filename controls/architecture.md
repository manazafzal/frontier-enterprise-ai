# Architecture overview

## How to review this portfolio in five minutes

Start with a failure that matters, inspect the native implementation, run the named check, then read the remaining risks. The public workbenches are bounded demonstrations; additional controls may run only in disposable local environments.

| System | Evidence plane | Decision plane | Execution plane |
|---|---|---|---|
| Agent Gateway | Typed tool request and approved evidence | Versioned policy, approvals, schema contract | Bounded local tool dispatch, durable outcomes, reconciliation |
| Release Gate | Frozen labelled examples and candidate/baseline predictions | Absolute and paired metrics, worst-slice and capacity rules | Records a review disposition; does not deploy a model |
| Decision Register | Versioned documents and human-confirmation requirements | Explicit unknown/hold, pinned rule and scope | Review/reopen workflow, not legal determination |
| ProofWeave | Drafts, reviewer slots, bounded correction worlds | Exact feasibility and uncertainty bounds | Local fenced reservations and release; public read-only |
| DataChronos | Source ledger events and time coordinates | Integer conservation and revision checks | Local commits and replay; no banking actions |
| Incident Atlas | Traces, fault replay and missing signals | Bounded diagnosis/review | Isolated fault study; no live repair |
| ContractOps | Amendments and authoritative clauses | Contract precedence and date checks | Evidence report; no contract changes |
| RevenueReconcile | Invoices and payment records | Integer reconciliation and exception rules | Audit output, no funds transfer |
| Dispute Trace | Versioned case facts and source evidence | Resolution prerequisites | Draft/hold, not customer-facing action |
| LedgerTrace | Meter events and billing inputs | Idempotency and integer balances | Study receipt/journal; no real invoices |
| GridShift Live | Historical public demand and provenance | Reserve and tail-risk gate | Advisory result only |
| FilingVerifier | Public filing facts, periods and units | Deterministic arithmetic checks | Evidence report only |
| CausalGuard | Public/simulated groups, balance, support | Identification checks and abstention | Effect estimate only; no policy enactment |
| LabelForge | Fixed reviewed examples/labels | Agreement and adjudication checks | Suggested labels; no external writes |

[Control contract](README.md) describes shared boundaries. These are logical planes, not claims that every system is running as a separate service or that a single production monolith exists. Read each native system's residual risk and verification pack before drawing conclusions.

## Named operational review cards

- [Agent Gateway](systems/agent-gateway.md)
- [CausalGuard](systems/causalguard.md)
- [ContractOps](systems/contractops.md)
- [DataChronos](systems/datachronos.md)
- [Decision Register](systems/decision-register.md)
- [Dispute Trace](systems/dispute-trace.md)
- [FilingVerifier](systems/filingverifier.md)
- [GridShift Live](systems/gridshift-live.md)
- [Incident Atlas](systems/incident-atlas.md)
- [LabelForge](systems/labelforge.md)
- [LedgerTrace](systems/ledgertrace.md)
- [ProofWeave](systems/proofweave.md)
- [Release Gate](systems/release-gate.md)
- [RevenueReconcile](systems/revenue-reconcile.md)

[Shared five-fault matrix](failure-matrix.md) · [Technical failure note](technical-note.md)
