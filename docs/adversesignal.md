# AdverseSignal — exploratory FAERS reporting screen
## Enterprise problem
A pharmacovigilance analyst wants a reproducible, reviewable explanation of potential disproportionality, avoiding reliance on a language model or opaque signal score. This is a research prototype, not validated clinical software, a recommendation about any medicine, or a substitute for a qualified regulator/pharmacovigilance analyst.

## Actual implementation
API contract: `run({mode:"live", drug:"ASPIRIN", reaction:"HEADACHE", start:"20240101",end:"20241231"}, ctx)`. Input names restricted to ASCII exact phrases, dates validated and bounded to 366 days. The server fetch adapter must enforce HTTPS allowlist `https://api.fda.gov/drug/event.json`, server-side credentials, retries/backoff and caching. `fetchJson("openfda", url, {ttlSeconds:86400})` must return `{data,provenance}`; the module never fetches in the browser. Live run uses four FDA aggregate date-count queries per overall/male/female slice rather than storing individual report records. Sum daily count buckets and derive residual other/missing sex as overall minus male/female. No error response is assumed to be zero; genuine zero can be represented by empty result buckets with valid upstream metadata. Results withheld for malformed buckets, impossible counts, differing dataset last_updated across queries, or nonexclusive slice sums. A failed live API run does not substitute fictional metrics.

A report is a unit, not a patient. Let A = matching drug and reaction, B = matching drug without reaction, C = all other reports with reaction, D = all other reports without reaction. Use total T, drug Dg, reaction E, overlap A; B=Dg-A, C=E-A, D=T-Dg-E+A. Exact generic-name field is partially harmonized; antinegative group includes unmatched product names. No attribution of a reaction to a particular co-mentioned drug.

* PRR = [A/(A+B)] / [C/(C+D)], log standard error sqrt(1/A−1/(A+B)+1/C−1/(C+D)).
* ROR = AD/BC, log standard error sqrt(1/A+1/B+1/C+1/D).
* Wald descriptive 95% CI = exp(log ratio ± 1.95996398454 × SE).
* Pearson chi-square = T(AD−BC)^2 / [(A+B)(C+D)(A+C)(B+D)].
* Exploratory threshold: PRR ≥2, chi-square ≥4, ROR lower 95% CI >1, all cells ≥5. Any signal in overall or slice, sparse/zero cell or significant directional reversal → REVIEW. No signal threshold is NOT safety. No continuity correction assumed, no adjustment for confounding or multiple comparisons.

## Reproduce
`node --test tests/adversesignal.test.mjs`. Fixture mode fixed inputs and fictional counts, explicitly BUNDLED FIXTURE; 11,000 reports, PRR 2, ROR 2.25, 95% ROR CI [1.902,2.662]. This is not an FDA finding. Mocked API fixtures are tests only. Live results are evidence only when upstream successful, source version and cache provenance recorded. FDA API direct basic queries gave HTTP 200 in cloud testing but compound count queries returned API_KEY_MISSING; no live compound result verified. Authenticate server-side with approved FDA API key if needed.

## Official sources
- https://open.fda.gov/apis/drug/event/ — reports, follow-ups, causality and incidence limitations
- https://open.fda.gov/apis/query-syntax/ — exact terms and Boolean query
- https://open.fda.gov/apis/timeseries/ — date counts
- https://open.fda.gov/apis/openfda-fields/ — harmonization coverage limitations
- https://open.fda.gov/apis/authentication/ — API keys and limits
- https://open.fda.gov/apis/drug/event/searchable-fields/ — API fields
Production gaps: versioned frozen FAERS extracts with deduplication/revisions, independent analyst-labelled evaluation and benchmark, clinically justified comparison groups and subgroup definitions, multiplicity and sensitivity analysis, audited access and validated data-processing pipeline, deployment and FDA query credential validation.

## Platform storage (28 Dec 2026)
The shared Supabase cache and HMAC audit receipt bridge are deployed. Compound OpenFDA queries require a free API key in this environment; fixture mode remains clearly labelled until an authentic API response is verified.
