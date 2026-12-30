# Portfolio index

[Live portfolio](https://manazafzal.com.au/) · [Curated research lab](https://manazafzal.com.au/lab/) · [Recorded scenario assurance](evidence/scenario-assurance/README.md)

## Six featured research systems

The corrected public source release passed 7,940 automated operator-style scenario retests. The case evidence distinguishes generated workflows, public-data-derived scenarios, and actual runtime/database checks. These are not six customer production deployments; current hosted walkthroughs may be narrower than the tested source.

| System | Source / architecture | Recorded results |
|---|---|---|
| Agent Gateway | [Implementation](apps/agent-gateway.mjs) · [Architecture](docs/agent-gateway.md) | [1,400 scenarios](evidence/scenario-assurance/gateway/) |
| Release Gate | [Implementation](apps/release-gate-review.mjs) · [Method](docs/release-gate-review.md) | [1,200 scenarios](evidence/scenario-assurance/release/) |
| Decision Register | [Implementation](studies/decision-register-v3/) · [Method](docs/decision-register.md) | [1,476 scenarios](evidence/scenario-assurance/register/) |
| DataChronos | [Current v3 source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/datachronos/v3) | [1,200 scenarios](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/evidence/scenario-assurance/datachronos) |
| Incident Atlas | [Current v3 source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/incident-atlas/v3) | [1,264 scenarios](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/evidence/scenario-assurance/atlas) |
| ProofWeave | [Current v3 source](https://github.com/manazafzal/last-review-slot/tree/main/v3) | [1,400 scenarios](https://github.com/manazafzal/last-review-slot/blob/main/v3/evidence/scenario-campaign/REPORT.md) |

## Eight selected supporting studies

| Study | Contribution | Source |
|---|---|---|
| ContractOps | Contract amendments, renewal evidence and notice windows | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/contractops) |
| RevenueReconcile | Exact AP reconciliation and exception evidence | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/revenue-reconcile) |
| Dispute Trace | Versioned support-resolution evidence | [Lab source](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/products-stage/dispute-trace) |
| LedgerTrace | Usage billing, integer ledger and idempotency; MeterTrace predecessor retained | [Engine and method](docs/ledgertrace.md) |
| GridShift Live | Public Victorian demand evidence and reserve-gate evaluation; earlier browser study retained | [Engine and method](docs/gridshift-live.md) |
| FilingVerifier | Public financial filing claim reconciliation | [Engine and method](docs/filingverifier.md) |
| CausalGuard | Observational effect and overlap/balance checks | [Engine and method](docs/causalguard.md) |
| LabelForge | Bounded browser-based reviewer agreement and labelling study | [Source](supporting-browser/layer-c.mjs) |

## Research lineage and historical experiments

The [Lab](https://manazafzal.com.au/lab/#research-lineage) groups 10 related/earlier entries under their current featured systems (AgentProof, Aegis, MCP Firewall; Sentinel, EvalDiff; Chronicle, Decree, Lease Evidence; older DataChronos and Incident Atlas guest versions). The names identify historical relationships, not a claim that each prototype is physically integrated in the current backend.

Thirteen smaller entries remain in the [historical archive](https://manazafzal.com.au/lab/#historical-archive): Aftermath, BlastRadius, Quorum, TemporalRAG, Covenant, Veritas, Veil, InferenceOps, FluxRoute, Lineage Guard, LinguaTrace, PatchProof and AdverseSignal. The remaining previously retired experimental routes and all source histories are preserved.

Other documentation and research fixtures remain in the repositories for reproducibility; they are not additional featured products.
