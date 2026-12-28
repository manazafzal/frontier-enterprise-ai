# PatchProof · vulnerability remediation decision support

## Business problem
An enterprise release manager sees a CVE alert but must decide whether a declared component is potentially affected and how many business services depend on it. PatchProof joins public vulnerability metadata with a fictional or explicitly authorized component inventory. It does not scan, connect to assets, provide exploit instructions or establish that a vulnerability can be exploited.

## Reproducible execution
`node --test tests/patchproof.test.mjs`

`node --input-type=module -e 'import {run} from "./apps/patchproof.mjs"; console.log(await run())'`

The default inventory is illustrative: three logical services, one historical component version, one dependent service. The default is not a live enterprise inventory. Custom input format:
- cve: public CVE ID, e.g. CVE-2021-44228.
- authorized: true, only for fictional or explicitly authorized inventory.
- inventoryComplete: boolean; absent means incomplete for custom inventory.
- assets: 1–100 objects containing unique logical id (not network coordinates), components (0–40 simplified CPE 2.3 strings), criticality (high/medium/low), dependsOn (validated logical IDs).

Input bounds cap runtime and prohibit arbitrary user-configurable URLs. The NVD query transmits only a validated public CVE ID. No inventory is sent to either source. The backend fetch context owns HTTPS endpoint allowlisting, rate limiting, bounded responses, cache, and truthful provenance. For CISA KEV the official canonical endpoint is attempted first, then CISA's own GitHub mirror, then an explicitly labelled illustrative fixture on the single demo CVE. NVD TTL requested 3600 seconds; KEV 21600 seconds. If an unrecognized CVE has no live/cache response, it is unavailable, never silently substituted with the example.

## Deterministic decision logic
- Direct match: supported simple positive OR CPE applicability statements with exact product and numeric dotted version range; AND, negation, unsupported product attributes/qualifiers or version ordering cause UNKNOWN. A positive supported OR branch remains actionable despite uncertainty elsewhere.
- Blast radius: unique reverse dependency transitive closure; cycles terminate and each service is counted once. Counts represent potential operational impact from the supplied topology, not a proof of runtime reachable code.
- Severity: NVD CVSS v4/v3.1/v3/v2 preferred in that order. Within version prefer NVD, then primary, then score. Record attribution and metric version.
- KEV: validate count, unique IDs and field shape before checking membership. Missing/truncated data means unknown, not negative.
- BLOCK: a direct match plus known exploitation, criticality in the impact closure, or CVSS >= 9.
- REVIEW: positive not subject to the block threshold, unsupported/unknown applicability, incomplete inventory, missing catalog evidence or fixture data.
- NO_KNOWN_MATCH: no supported match given complete inventory and usable non-fixture source responses; not a release authorization. No outcome claims a system is safe.

The CISA remediation recommendation and federal due date are documentary evidence only. Consult vendor guidance and run approved staging/remediation verification before signing release approval.

## Verification
28 local tests passed, covering version boundaries, unsupported CPE logic, cyclic dependencies, ID/URL injection refusal, duplicate rows, wrong CVE, incomplete inventory, malformed/truncated data, image-free deterministic results and canonical-to-official-mirror fallback. Tests use authored fixtures and mocked source responses, not production infrastructure.

Cloud computer direct source exercise: canonical NVD returned HTTP 200 (87,139 bytes, one record); canonical KEV returned 403; official CISA GitHub mirror returned HTTP 200 (2,012,516 bytes, 1,867 records). The engine consumed those actual captured JSON responses (not mocked data), resulting BLOCK, one direct match, one indirect dependent, two assets of unknown applicability, CVSS 10 and KEV membership. This verifies the parser against actual upstream response shape; not proof of deployed server or Supabase availability. Verify current results from the deployed runtime separately.

## Primary sources
- NVD vulnerability API and CPE hierarchy: https://nvd.nist.gov/developers/vulnerabilities
- NVD developer practices: https://nvd.nist.gov/developers/start-here
- CISA KEV canonical catalog: https://www.cisa.gov/known-exploited-vulnerabilities-catalog
- CISA-maintained mirror, update cadence and schema: https://github.com/cisagov/kev-data

## Production prerequisites
Use an authenticated tenant's approved SBOM and inventory with version provenance, vendor-specific package version semantics, full CPE logical expression engine and VEX lifecycle. Include historical source snapshots, proper SLOs for freshness and data quality, approval workflow, access control, and append-only persisted audit events. This prototype relies on its hosting wrapper for cryptographic audit and cache enforcement; do not present unit tests or the source exercise as deployment certification.

## Platform storage (28 Dec 2026)
The public application now uses the shared dedicated Supabase cache and signed audit receipt bridge. Catalog provenance remains per source; unavailable upstream responses never masquerade as live.
