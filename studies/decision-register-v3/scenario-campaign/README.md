# Decision Register: bounded scenario assurance, fourth pass

This is **simulated operator acceptance**, not 1,476 human participants, legal
opinions, real tenancy decisions, live LLM inferences or client deployments.
The cases exercise the actual public/fixture evidence implementation and local
research policy engine without real personal data or external effects.

## Reproduce (Node 24.24.0; no additional package required)

From the repository root, with an empty output directory:

```sh
mkdir /tmp/register-scenario-replay
node studies/decision-register-v3/scenario-campaign/run.mjs --plan \
  /tmp/register-scenario-replay/plan.json
node studies/decision-register-v3/scenario-campaign/run.mjs --run \
  /tmp/register-scenario-replay/plan.json /tmp/register-scenario-replay/results.jsonl
```

The scenario generator independently defines the documented vocabulary and
truth-table expectations. The plan is emitted before evaluation and hashed
(SHA-256 70d950f0ef3778db595e2974137421b2920eac8b0ea3deb95bc327cf966ffa7f).
The runner rejects duplicate combinations of scenario runtime inputs and
review controls, verifies the plan is unchanged and reports one line per case.
Each line contains exact fictional input, expected/observed outcome, provenance
hashes/offsets, supporting invariants and failure details. Source excerpt
identities retain official URL, locator, recorded verification date and hash.

| Family | Cases |
|---|---:|
| Complete enumeration of six evidence criteria (including unknowns) | 972 |
| Review interruptions, duplicated/contradictory evidence and multilingual copying | 144 |
| Lease notice dates, amendments, context and reviewer metadata | 120 |
| Operator lifecycle, return, correction, stale version and event chain | 144 |
| Six actual frozen historical public regulatory excerpts, paired with missing or unreviewed fictional facts | 96 |
| **Total distinct combinations** | **1,476** |

These are bounded rule and workflow scenarios, not independent model-quality
examples. The exhaustive grid is Cartesian, the review/notice grids cover
meaningful control combinations, and the real-document group uses six **short
pinned excerpts**, not 96 distinct real client documents. All 96 must remain HOLD;
regulatory text cannot substitute for evidence about a business. The excerpts
were previously observed and frozen by the repository; the campaign rechecks
their digests without fetching mutable live pages.

## Defects reproduced before correction

The unchanged plan initially passed 1,432 and failed 44. A repeated checkbox
was treated as a complete review (12 cases); numeric reviewer/author aliases
were accepted by two review helpers (22 total cases); an amendment with an
invalid original calendar date was accepted in 10 cases. Fixes enforce exactly
six distinct confirmations, bounded string actor identities and calendar
validity of both dates. All 1,476 passed with the same plan after correction.
Two consecutive final runs produced identical result bytes (SHA-256
d0890cae9c0e368185147efaf2e2017ea422a65cbc644059a3738f2de1313ef1).

Separate tests: 15 evidence/notice unit tests; 15 operator unit tests; real
disposable PostgreSQL 17.12 integration including 33 local HTTP workflow
tests, 2 evidence/UTF-8 suites and 2 notice/recovery suites; actual Chromium
desktop and iPhone-width operator return walkthrough. Those separate checks
are not counted in the 1,476.

No production readiness, customer outcome, independent human review or
general semantic entailment claim is supported by this campaign.
