# Six-program operator scenario assurance
**Recorded 30 December 2026 · corrected release candidate · automated simulation, not field testing.**

The campaign exercised each actual local implementation with predeclared expected outcomes, independent oracles where applicable, and complete per-case inputs and results. It used ordinary enterprise operator workflows, unusual inputs, recovery and interruptions, plus real public source data where appropriate. All six campaigns were executed again on the integrated candidate; successful expected HOLD/BLOCK/rejection means protective behavior worked, not that every operation was approved.

| Product | Distinct primary scenarios | Final matched | What the evidence demonstrates |
|---|---:|---:|---|
| Agent Gateway | 1,400 | 1,400 | 28 workflow families; real loopback MCP/HTTP and PostgreSQL, 2,050 verified receipts, 1,250 local dispatches matched exactly to reservations |
| Release Gate | 1,200 | 1,200 | Actual reviewer endpoint across eight sectors and 15 meaningful families; 160 expected PASS and 1,040 expected BLOCK |
| Decision Register | 1,476 | 1,476 | Evidence combinations, duplicate/unknown review, UTF-8 quotes, amendments, stale policy/record lifecycle; frozen public excerpts among fixtures |
| DataChronos | 1,200 | 1,200 | 30 accounting workflow families using a public UK spending baseline; 440 corrections, 40 deduplicated retries, 720 expected rejections; independent balances and historical query checks |
| Incident Atlas | 1,264 | 1,264 | 100 real owned HTTP/OpenTelemetry 20-process fixture runs, plus partial tracing, interruption, ordered recovery and operational notice scenarios |
| ProofWeave | 1,400 | 1,400 | Exact independent scheduling oracle, 1,200 generated workload shapes + 200 public code-review metadata-derived batches; separate additional 1,200 revision/cancellation controls excluded from total |
| **Total** | **7,940** | **7,940** | Six integrated local reruns; distinct primary scenarios within each program, not 7,940 people or independent real incidents |

## Real public data and actual runtime checks

- **Release Gate:** 360 distinct historical Banking77 rows across two recorded offline studies (source row and text overlap both zero); replay only. New actual UCI Optical Recognition of Handwritten Digits classifier comparison ([CC BY 4.0](https://doi.org/10.24432/C50P49)): source train 3,823 and test 1,797, fixed binary OCR task. Logistic regression vs random forest improved exact accuracy from 1,693/1,797 (94.21%) to 1,732/1,797 (96.38%) while positive recall dropped 297/354 to 293/354. The gate rejected the candidate (BLOCK). Two local runs produced identical predictions. Contributor-cluster IDs unavailable; iid intervals conditional, not prospective field evidence. The three dataset replay requests/2,157 data rows and SciPy checks are additional, not counted as primary scenarios.
- **DataChronos:** [UK Department for Transport spending over £25,000, December 2025](https://www.gov.uk/government/publications/dft-spending-over-25000-december-2025), OGL v3, 543 curated genuine public rows. The 1,200 corrections/rejections are simulated accounting actions against that frozen source, not actual transactions. Both native PostgreSQL 16.16 and 17.12 matched with identical non-timing records; all accepted corrections independently audited, zero incorrect account digests.
- **ProofWeave:** 800 real public MediaWiki Gerrit [code-review metadata](https://www.mediawiki.org/wiki/Gerrit) rows, 200 nonoverlapping four-change batches (199 normalized workload shapes). Actual patchset/time metadata was transformed into assumed staffing, deadlines and corrective work; no claim of real reviewers or historical approvals. Engine, Supabase edge and hosted solver copies matched on each primary case.
- **Decision Register:** six frozen authentic OAIC/AUSTRAC/Privacy Act source excerpts used in 96 scenario variants involving fictional business facts and missing context; this is not 96 actual business decisions or legal advice.
- **Incident Atlas:** 16 normalized public notice metadata rows from two genuine provider incidents, yielding 64 as-of reconstruction cases. The 100 owned local process cases are instrumented real HTTP/trace execution on fictional services, not live provider outages.
- **Agent Gateway:** 200 variants adapted from four benign public AgentDojo MIT benchmark intents at pinned revision; fictional benchmark, not actual enterprise records. Local Ed25519 signatures/receipts and PostgreSQL reservations are real; no external effect, no actual user agent evaluation or penetration testing claimed.

## Regression and release boundary

The combined Frontier unit suite passed 296/296 with zero lint errors and executable source lines checked to 120 characters. ProofWeave 29/29 named tests, disposable PostgreSQL lifecycle and contention verification, and actual desktop/mobile Chromium browser workflows. Release import browser tests passed 1440×900/390×844. Other domain-specific regression and real native database evidence is in the record. Prior failures are retained separately for engineering traceability; the main results show corrected final retests. Counts do not establish bug-free software, actual client outcomes, independent human approval, independently collected prospective data or complete enterprise production maturity. The original master blueprint's outstanding formal release criteria still apply.

Each compressed JSONL record shard contains complete actual output with expected result and original input/identity or reproducible input hash. The index lists counts, compressed and decompressed hashes. Reproduce with the runner referenced in the repository's domain documentation; timings/signatures/HTTP trace IDs may vary. No paid services, no external user data and no live mutating side effects were required.

### Repository records
This repository contains Agent Gateway, Release Gate and Decision Register case records.
Verify with `(cd evidence/scenario-assurance && sha256sum -c SHA256SUMS)`.
Other systems are in the corresponding public source repositories.

## Browse the recorded case evidence

- [Agent Gateway — 1,400 scenarios](gateway/README.md)
- [Release Gate — 1,200 scenarios](release/README.md)
- [Decision Register — 1,476 scenarios](register/README.md)

[ProofWeave — 1,400 scenarios](https://github.com/manazafzal/last-review-slot/blob/main/v3/evidence/scenario-campaign/REPORT.md)

[DataChronos and Incident Atlas records](https://github.com/manazafzal/enterprise-ai-systems-lab/tree/main/evidence/scenario-assurance)
