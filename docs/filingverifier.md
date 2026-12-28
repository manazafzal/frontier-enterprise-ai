# FilingVerifier — SEC multi-filing evidence desk

An analyst selects an issuer CIK, exact fiscal start/end, currency, and the date through which they want to consider disclosures. FilingVerifier pulls the SEC companyfacts record and compares values only for the same standard GAAP tag, reporting unit and exact period. Optional numeric claims specify the tag, exact accession (recommended), integer value and scale; differing claims go to review, not automatic fraud classification.

## Interface

`run({cik:"320193", start:"2023-10-01", end:"2024-09-28", asOf:"2026-12-28", unit:"USD", mode:"live", tolerance:0, claim:{tag:"Assets",value:364980,scale:"million",accession:"0000320193-24-000123"}},ctx)`.

CIK must be numeric. Dates are exact ISO calendar dates. `asOf` excludes later filings, not later publication updates to this API. `mode:"fixture"` is explicitly a fictional Meridian Manufacturing example with a different issuer CIK; it never impersonates Apple or SEC data. `tolerance` is a nonnegative integer in raw reporting units. The default tolerance is zero; SEC companyfacts lacks source precision metadata, so a difference is review evidence only. No browser-provided headers or URLs are used.

## Deterministic process

1. Request the exact SEC companyfacts path using a server-only adapter, SEC-compliant contact header, conservative rate controls and 86,400 s TTL. API returns standard taxonomy data by concept and unit.
2. Validate issuer identity, exact date/unit matching, form (10-K/Q or amendment), accession, filed date, and parse values as integers. Reject unsafe JSON numbers rather than silently rounding. Exact decimal integer strings are accepted; arithmetic uses BigInt.
3. Deduplicate equal evidence. Conflicting same-key facts or metadata are explicitly ambiguous, never silently taken as newest.
4. Compare adjacent reports in filed-date order. Same-day accession sort is deterministic **not** a chronology claim. Changes, including amended filings, are review evidence. No automatic restatement diagnosis.
5. Check balance-sheet total agreement, assets = liabilities + total equity including noncontrolling interests when present, and gross profit = explicit contract revenue less reported cost of revenue or cost of goods **and services** sold. Never combine operands from different accessions, dates, units or inconsistent filing metadata. No alias substitution when cost tags disagree.
6. Optional claim comparison has explicit units/thousand/million/billion scaling. If reports disagree and no accession is identified, abstain. All output amounts are exact integer strings; sources show accession and dates. Review if any difference exceeds stated tolerance; abstain on missing evidence; pass only if no required check is unavailable and one or more checks match.

## Evidence and limitations

- Official API docs: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
- SEC fair access and developer guidelines: https://www.sec.gov/about/developer-resources (global user limit 10 requests/s; aggregate deployment should be substantially lower).
- XBRL guide: https://www.sec.gov/files/edgar/filer-information/specifications/xbrl-guide-2026-10-23.pdf
- Live server-side fetch in development, 2026-12-28 UTC: SEC URL `https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json`; HTTP 200, 3,859,564 bytes, SHA256 `f085735b4d08fb116ade18d24247ffabe11df8eb52eae6556b165831f15ef1ad`. Actual evaluation for Apple FY ended 2024-09-28 produced 36 normalized facts, 9 accessions, 8 matching arithmetic checks, 19 abstentions, zero above-tolerance differences. Overall ABSTAIN, not a clean audit opinion. Example 2024 10-K accession 0000320193-24-000123: assets and total liabilities/equity each USD 364,980,000,000; gross profit matches computed USD 180,683,000,000. This snapshot is not bundled as current data; deployment fetch and Supabase cache must be verified separately.
- `node --test tests/filingverifier.test.mjs` — 22 passed, synthetic edge cases and adapter contract (not 22 independent SEC verification sets).
- No document-wide audit, fraud determination, financial advice, guarantee of full audit coverage or verification of XBRL source precision. No special issuer relationship with SEC. Original research prototype, not accounting service.

Production next: external API rate control across invocations and shared cache, secure audit chain, original XBRL context/decimals retrieval, versioned source hashes and original filing archive links. Large issuers' companyfacts responses may exceed a narrow response budget; default Apple was 3.9 MB.

## Deployed integration (28 Dec 2026)
The public site made a real SEC companyfacts request, stored it in PostgreSQL and persisted a signed audit receipt. A second execution returned CACHED LIVE from the same Supabase storage and persisted another receipt. SEC numeric ambiguities still abstain; not an audit opinion.
