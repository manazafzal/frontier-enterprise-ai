# Repository assurance — 31 December 2026

Scope: code and dependency evidence for the six featured systems and eight supporting studies.
Public demos use synthetic or public data; this document is not a security certification or legal clearance.

## Verified original remediation cases

The original remediation package specified thirteen ordinary offline behavioural checks. Its first
run recorded eight failures; its five FilingVerifier safeguards already passed. The unchanged
runner was re-executed against Frontier main
[80357ae](https://github.com/manazafzal/frontier-enterprise-ai/commit/80357ae59900b30cd361fcfa4d474186f9a0ff1b).
All thirteen now pass, including every previously failing case. Durable individually reported tests:

```sh
node --test tests/original-remediation.test.mjs
```

| Original failing case | Verified fixed outcome |
| --- | --- |
| CausalGuard minimum cell | Entry point matches helper REFUSE |
| CausalGuard propensity | Entry point matches helper REFUSE |
| CausalGuard balance threshold | Entry point matches helper REFUSE |
| CausalGuard DiD pre-trend threshold | Entry point matches helper REFUSE |
| CausalGuard null request | Explicit refusal before source work |
| LedgerTrace invoice without events | BLOCK; no sample substitution |
| GridShift null request | Validation refusal before any feed query |
| GridShift array request | Validation refusal before any feed query |

Five separate FilingVerifier protections remain green: complete filing; earlier dispute despite
later matching claim; incomplete scope; missing claim; arithmetic mismatch. No production records
were used and no external data sources were queried. These are thirteen contract checks, not thirteen
new human-reviewed or production cases.

## Dependency contract

The verifier checks explicit paths for all four npm manifests/lockfiles and four requirements files
in the maintained scope, exact direct pins, root/dependency agreement, integrity metadata, and
declared dependency licence metadata. It fails for missing, duplicate or unrecognised repository
inputs rather than silently skipping them.

```sh
node scripts/verify-dependency-contract.mjs
# Optional sibling checkouts; use the explicit name=directory form for nonstandard checkout names.
node scripts/verify-dependency-contract.mjs \
  frontier-enterprise-ai=. \
  enterprise-ai-systems-lab=../enterprise-ai-systems-lab \
  last-review-slot=../last-review-slot
```

The optional historical model runner's direct dependency now declares the exact 3.8.1 already
recorded in its lock. Neither a resolved package entry nor model artifact changed. Four lockfiles
have complete declared integrity and licence fields. Python direct requirements use exact versions,
but transitive hash-locked Python environments and system-package snapshots are **not established**.
GitHub Actions workflows use read-only contents permissions, but third-party action versions use
major tags, not immutable commit pins. These are remaining supply-chain reproducibility limits.

## Dependency advisory snapshot

Read-only npm registry advisory checks on exact lockfiles, 31 December 2026:

| Scope | Locked package entries | Advisories | Status |
| --- | ---: | ---: | --- |
| Frontier core | 192 | 0 | No known npm advisory findings at check time |
| Lab three-plane reference | 14 | 0 | No known npm advisory findings at check time |
| ProofWeave v3 | 14 | 0 | No known npm advisory findings at check time |
| Decision Register historical offline model runner | 78 | 4 high | **Historical only; not release-approved** |

The historical model environment had no automatic compatible remediation offered by npm. A separate
candidate lock for Transformers 4.4.0 produced 68 package entries with no npm advisory findings.
It was resolved, not installed or executed, and has not reproduced model inference. Changing the
historical runtime would invalidate its recorded environment. Keep old artefacts and score/review
code separate from a future upgraded model arm; do not deploy the archived runner or accept
untrusted inputs through it. Existing frozen outputs can be re-scored without installing it.
A new run must identify its actual runtime, use verified model files and retain both sets of results.
An advisory result is time-bound and cannot prove absence of vulnerabilities.

## Python advisory follow-up

Eleven distinct exact direct requirements were audited across the original Frontier/Lab declarations,
finding three advisories in two package versions. A separate clean Lab environment removes the unused
Pillow dependency from the five retained guests and upgrades the paired OpenTelemetry API/SDK to
1.46.2, including their explicit resolved runtime pins. All eleven resolved distributions returned
zero known advisories at check time; pip check, the complete Lab core suite and ten actual-process
Atlas diagnostic tests passed. The Lab changes are subject to independent repository review and
deployment verification. This does not validate every Frontier transitive Python dependency.

## Licence and account controls: explicit remaining decisions

The owner selected public visibility with reuse rights reserved rather than an open-source licence.
[Rights and reuse](../RIGHTS.md) records this choice for original material only. Third-party code,
dependencies, datasets and model assets remain subject to their original terms. Nested package
metadata, dependency SPDX strings and vendored notices are not substitutes for a compatibility
review. In particular, the historical model lock declares LGPL and combined licence expressions
that require distinct review.

Actual account-level branch protection, Dependabot and secret-scanning settings were not established
from accessible repository metadata. No private credentials were scanned or exported. Repository
security policies state private reporting channels and prohibit destructive or third-party testing.
The recorded audits do not establish tenant security of a customer deployment, enterprise operational
assurance, independent human validation, or compliance certification.
