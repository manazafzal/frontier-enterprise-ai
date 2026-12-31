# A viable review calendar can still be unsafe

**ProofWeave · operational failure case · bounded local engineering**

Imagine two AI-assisted drafts arrive before a deadline. A reviewer can finish either draft's first review and one later correction. A plan built around one correction happening at a time can admit both. But a correction to one draft does not prevent a correction to the other. If both require work, the calendar can become infeasible after both were admitted.

The existing declared-world schedule admitted both drafts in this frozen synthetic case. When we added the explicit joint correction world, the same exact solver admitted only the higher-priority draft. This is not a forecast about how often corrections occur; it is a conservative control under a specified maximum.

| Frozen case | Previously declared worlds | Joint bound |
|---|---|---|
| tail-03 | Both drafts admitted | Only draft b admitted |
| tail-02 | Draft admitted | HOLD; no feasible individual plan |
| tail-04 | Not applicable | COMPUTE_WITHHELD; missing bound |

The chosen mechanism is to compile the explicit joint maximum-demand world into the immutable evidence **before** collecting approval. The verifier checks every retained scenario and reserves its union of review slots. A stale approval for the original case cannot authorize the changed compiled case. In a separate disposable PostgreSQL fixture, a fresh approved compiled case reserved the initial review and two correction slots. Cancellation released all three, and the audit event chain verified. This does not authorize an external effect or establish a real workplace capacity forecast.

[Named cases and recorded output](https://github.com/manazafzal/last-review-slot/tree/main/v3/evidence/control-uplift) · [Native implementation](https://github.com/manazafzal/last-review-slot/tree/main/v3/engine) · [Control contract](README.md)

**Remaining uncertainty:** upper bounds are supplied by the operator and not calibrated with real reviewer workloads. The bounded exact solver can withhold a computation at its resource limit. Larger schedules may need a validated alternative solver. The public workbench remains a read-only signed fixture demonstration. No customer adoption or measured human-review outcomes are claimed.
