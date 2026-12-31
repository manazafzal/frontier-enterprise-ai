# Shared failure injection matrix

Each applicable transformation runs against the actual bounded engine. PASS means the expected control behavior occurred, not a permission to act. Some systems correctly refuse or HOLD. N/A is explicitly explained in the raw evidence.

**64 passed / 0 failed / 6 not applicable**.

| System | Late/order | Missing | Schema drift | Capacity | Conflict |
|---|---|---|---|---|---|
| [agent-gateway](systems/agent-gateway.md) | N/A | PASS | PASS | N/A | PASS |
| [causalguard](systems/causalguard.md) | PASS | PASS | PASS | PASS | PASS |
| [contractops](systems/contractops.md) | N/A | PASS | PASS | N/A | PASS |
| [datachronos](systems/datachronos.md) | PASS | PASS | PASS | PASS | PASS |
| [decision-register](systems/decision-register.md) | PASS | PASS | PASS | PASS | PASS |
| [dispute-trace](systems/dispute-trace.md) | PASS | PASS | PASS | PASS | PASS |
| [filingverifier](systems/filingverifier.md) | PASS | PASS | PASS | N/A | PASS |
| [gridshift-live](systems/gridshift-live.md) | PASS | PASS | PASS | PASS | PASS |
| [incident-atlas](systems/incident-atlas.md) | PASS | PASS | PASS | PASS | PASS |
| [labelforge](systems/labelforge.md) | PASS | PASS | PASS | PASS | PASS |
| [ledgertrace](systems/ledgertrace.md) | PASS | PASS | PASS | PASS | PASS |
| [proofweave](systems/proofweave.md) | N/A | PASS | PASS | PASS | PASS |
| [release-gate](systems/release-gate.md) | PASS | PASS | PASS | PASS | PASS |
| [revenue-reconcile](systems/revenue-reconcile.md) | PASS | PASS | PASS | PASS | PASS |

[Exact matrix and outcomes](injections/matrix.json) · [Reproduce](verify_injections.py). All six replay artefacts retain their own scope and expected outputs; the matrix is only a summary.

Late data is tested as order or version perturbation when the engine is batch-based; this is not a claim of a live event-ingestion pipeline. Remaining N/A cases are not counted as passes.
