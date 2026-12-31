# Enterprise Control Contract

A common review standard for the six featured systems and eight supporting studies. This is an independent, AI-assisted engineering portfolio using public and simulated data, not an operational certification.

## One boundary, three planes

```mermaid
flowchart LR
  I["Untrusted input"] --> E["Evidence: frozen inputs, provenance, validation"]
  E --> D["Decision: pinned rules, evidence checks, explicit abstention"]
  D --> X["Execution: bounded local effects or no effect"]
  X --> R["Receipts: immutable or hash-linked audit artefacts"]
  D --> R
  E --> R
```

Evidence may establish facts, never its own authority. A decision must not create an effect unless its evidence and approval checks permit it. Separate decision and effect outcomes: a successful policy check is not proof of successful execution. Unknown effects require reconciliation, never blind retries.

## Required per-system contract

| Control | Enforcement and evidence required |
|---|---|
| Decision boundary | Allowed and prohibited decisions, explicit effect scope. |
| Evidence | Mandatory inputs, independent source checks where applicable, incomplete evidence rules. |
| Fail closed | Enumerated refusal/hold/review conditions; no silent downgrade. |
| Receipt | Native receipt or deterministic evidence envelope, linked to frozen bytes and replay procedure. |
| Resource bound | At least one independently tested hard bound; explain when a computation is withheld. |
| Residual risk | Limits remaining after successful tests, including trust assumptions. |
| Reproducibility | Pinned dependencies, source revision, commands, frozen input/output digests and known differences. |

An evidence envelope is not a production audit log. This contract distinguishes signed native receipts, unsigned checksummed artefacts, synthetic test receipts, and unverified/missing controls. The verifier does not promote any result to a claim of operational maturity.

## Common receipt envelope v1

A transport-independent reference to native evidence (not a replacement for its signature or validation). The schema is [receipt.schema.json](receipt.schema.json). The digest commits to the UTF-8 JSON encoding of the payload and signature descriptor using sorted ASCII keys, no whitespace, valid Unicode scalar strings, booleans/null, safe integers only and arrays/objects. No floats; represent fractional measurements as explicit decimal strings. Reject duplicate keys when loading JSON. Canonicalization is deliberately scoped, **not RFC 8785**; signed native receipts retain their own protocol. Domain separation: `manaz.control-receipt.v1\0` before canonical bytes of {payload, signature}. Signature is optional only when labelled UNSIGNED_CHECKSUM or NATIVE_REFERENCE; a native signature stays verified by its original verifier, not by this wrapper. No private/student/customer data belongs in public evidence.

Hash chaining is a tamper-evident reference, not independent anchoring: anyone who can rewrite the whole manifest could recompute the hashes. External trust needs independently retained checkpoints and keys. A current validation cannot retroactively establish a historical event happened.

## Verification

Each system has a machine-readable contract, named operational cases, frozen artefact hashes, and a critical-path command. The portable receipt timestamp is the date the offline evidence envelope was assembled, not the historical event timestamp. Where native outputs are deterministic the replay must compare exact canonical result digests; elapsed time, signatures generated with fresh keys and random nonces are checked by their own native tests, not falsely normalized into identical receipts.

```sh
python3 controls/verify_all.py --root ../ --check-only
python3 controls/verify_all.py --root ../
```

The root is a directory of checkouts named `frontier`, `lab`, `proof`; install pinned repository dependencies first (follow each README), run in disposable local environments only. Set PG_BIN_DIR and PG_SHARE_DIR to the disposable PostgreSQL binaries and share directory when they are not on PATH. The runner never calls paid services or hosted customer systems. A failed or skipped check remains visible. Fixture hash verification is distinct from re-execution; inspect the emitted report for both. See [shared failure matrix](failure-matrix.md) and [portfolio index](../PORTFOLIO.md) and [architecture overview](architecture.md).

For the exact comparison, run the checks from three sibling local checkouts after installing the pinned dependencies. No remote database, provider credential or paid service is required. Example:

```sh
mkdir -p review && cd review
git clone https://github.com/manazafzal/frontier-enterprise-ai.git frontier
git clone https://github.com/manazafzal/enterprise-ai-systems-lab.git lab
git clone https://github.com/manazafzal/last-review-slot.git proof
(cd frontier && npm ci)
(cd proof/v3 && npm ci)
(cd lab/architecture/three-plane-reference && npm ci)
python3 -m pip install -r lab/products-host-stage/requirements.txt
python3 -m pip install -r lab/products-stage/incident-atlas/v3/requirements.txt
export PG_BIN_DIR="$(pg_config --bindir)" PG_SHARE_DIR="$(pg_config --sharedir)"
python3 frontier/controls/verify_all.py --root . --output local-report.json
```

The [matrix](failure-matrix.md) reports all five fault classes for all fourteen
systems: applicable cases are executed; inapplicable cases are labelled.
