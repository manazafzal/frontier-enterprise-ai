# Portfolio index

[Live portfolio](https://manazafzal.com.au/) · [Curated research lab](https://manazafzal.com.au/lab/) · [Recorded scenario assurance](evidence/scenario-assurance/README.md)

[Architecture overview and review path](controls/architecture.md) · [Shared control contract](controls/README.md)

## Six featured research systems

The corrected public source release passed 7,940 automated operator-style scenario retests. The case evidence distinguishes generated workflows, public-data-derived scenarios, and actual runtime/database checks. These are not six customer production deployments; current hosted walkthroughs may be narrower than the tested source.

| System | Source / architecture | Recorded results |
|---|---|---|
| [Agent Gateway](controls/systems/agent-gateway.md) | [Implementation](apps/agent-gateway.mjs) · [Architecture](docs/agent-gateway.md) | [1,400 scenarios](evidence/scenario-assurance/gateway/) |
| [Release Gate](controls/systems/release-gate.md) | [Implementation](apps/release-gate-review.mjs) · [Method](docs/release-gate-review.md) | [1,200 scenarios](evidence/scenario-assurance/release/) |
| [Decision Register](controls/systems/decision-register.md) | [Implementation](studies/decision-register-v3/) · [Method](docs/decision-register.md) | [1,476 scenarios](evidence/scenario-assurance/register/) |
| [DataChronos](controls/systems/datachronos.md) | [Current v3 source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/datachronos/v3) | [1,200 scenarios](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/evidence/scenario-assurance/datachronos) |
| [Incident Atlas](controls/systems/incident-atlas.md) | [Current v3 source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/incident-atlas/v3) | [1,264 scenarios](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/evidence/scenario-assurance/atlas) |
| [ProofWeave](controls/systems/proofweave.md) | [Current v3 source](https://github.com/manazafzal/last-review-slot/tree/main/v3) | [1,400 scenarios](https://github.com/manazafzal/last-review-slot/blob/main/v3/evidence/scenario-campaign/REPORT.md) |

## Eight selected supporting studies

| Study | Contribution | Source |
|---|---|---|
| [ContractOps](controls/systems/contractops.md) | Contract amendments, renewal evidence and notice windows | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/contractops) |
| [RevenueReconcile](controls/systems/revenue-reconcile.md) | Exact AP reconciliation and exception evidence | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/revenue-reconcile) |
| [Dispute Trace](controls/systems/dispute-trace.md) | Versioned support-resolution evidence | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/dispute-trace) |
| [LedgerTrace](controls/systems/ledgertrace.md) | Usage billing, integer ledger and idempotency | [Engine and method](docs/ledgertrace.md) |
| [GridShift Live](controls/systems/gridshift-live.md) | Public Victorian demand evidence and reserve-gate evaluation | [Engine and method](docs/gridshift-live.md) |
| [FilingVerifier](controls/systems/filingverifier.md) | Public financial filing claim reconciliation | [Engine and method](docs/filingverifier.md) |
| [CausalGuard](controls/systems/causalguard.md) | Observational effect and overlap/balance checks | [Engine and method](docs/causalguard.md) |
| [LabelForge](controls/systems/labelforge.md) | Bounded browser-based reviewer agreement and labelling study | [Source](supporting-browser/layer-c.mjs) |

## Implementation and evidence retention

Only the six featured systems and eight selected supporting studies are advertised.
The predecessor implementation and frozen evidence described in [retention notes](docs/retention.md) are not separate portfolio entries. Prior revisions remain in Git history.
