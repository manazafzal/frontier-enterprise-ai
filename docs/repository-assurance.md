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

## Licence and account controls: explicit remaining decisions

The three maintained repositories have no top-level LICENSE declaration. Public visibility does not
establish an open-source licence. The owner should select a licence after checking rights in code,
public datasets, inherited artefacts, and third-party model assets. MIT is a short permissive choice;
Apache-2.0 adds an explicit patent grant; rights-reserved/public-view-only is a different choice
if the intent is not redistribution. None was silently selected. Nested package metadata, dependency
SPDX strings and vendored notices are not substitutes for that review. In particular, the historical
model lock declares LGPL and combined licence expressions that require distinct review.

Actual account-level branch protection, Dependabot and secret-scanning settings were not established
from accessible repository metadata. No private credentials were scanned or exported. Repository
security policies state private reporting channels and prohibit destructive or third-party testing.
The recorded audits do not establish tenant security of a customer deployment, enterprise operational
assurance, independent human validation, or compliance certification.
