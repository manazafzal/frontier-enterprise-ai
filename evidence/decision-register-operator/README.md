# Decision Register — simulated operator and reviewer walkthrough

**Scope:** AI-simulated operator usability and engineering verification, not actual human-user research, legal advice,
compliance certification, or a decision about a real person. No public or hosted database mutations. The browser-only
classifier remains independent of the local-only authenticated fictional review service.

## Verified problem and correction

The live browser-only classifier rendered a static `REVIEW HOLD` heading for all six cases, even when the statutory
conditions were met and the fictional case assumptions were complete, or when a negative condition meant disclosure
was not triggered. It also omitted the explicit conservative hold reason from the visible note and the downloaded
fictional draft. This made a reviewer unsure which evidence gap to resolve.

The browser classifier now uses the already-reviewed `reviewHoldReason` function shared with the local service. The
classification itself, APP/AML source registry, all legal rationale text and server rules are unchanged. The statutory
result and workflow readiness are deliberately separate:

- No unresolved assumed facts or draft categories: `HUMAN REVIEW REQUIRED`. Even a `NOT_TRIGGERED` result is not a
  legal determination or approval. The independent reviewer remains necessary before a fictional record is recorded.
- Unknown assumptions or unresolved changed decision kind/data categories: `REVIEW HOLD` plus the exact existing
  hold reason and qualified-review instruction. A definite negative statutory condition can coexist with a workflow
  hold; the distinction is preserved.
- JSON export mirrors `holdReason` (null if none), `reviewStatus`, statutory `status`, existing conditional draft,
  `reviewed: false` and `legalAdvice: false`. No stored record, actual human review or real decision is implied.

## Actual tests on the separate local candidate

- 14/14 targeted Decision Register unit tests, including all 5,832 possible combinations of the six fictional cases
  and their bounded fact selectors, zero mismatches and 5,265 conservative holds.
- Real Chromium static browser tests, 24/24 observations at desktop 1440×900 and mobile 390×844. Includes six defaults,
  changed decision role, unknown coverage, negative plus unknown, unconfirmed personal-information categories,
  pre-commencement date, reset, and JSON export agreement. Four genuine JSON downloads were verified; the remaining
  cases inspect the exact exported Blob in browser test instrumentation to avoid Chromium automatic-download limits.
  Zero browser exceptions and no horizontal overflow.
- Existing native PostgreSQL + HTTP integration, 33/33 tests: server-owned identity and role isolation, hostile/malformed
  input refusal, unresolved-scope HOLD, distinct reviewer approval, RETURN, material versions reopening and invalidating
  approval, replay/concurrency, hash integrity, runtime grants, restart and database outage. Real disposable cluster,
  not hosted data or customer use.
- Existing local-browser mock response-loss replay, desktop and mobile: historical approval never presented as the latest
  record; same retry key/body, cleared approval and safe unverified-state pause if latest re-read fails. This replay
  test is an explicit UI mock, not an actual human reviewer session.

Raw transcripts and browser result JSON are retained in this directory. The new browser test runs in CI after the
existing response-loss test; no live endpoint or account is required.

Remaining practical limitation: an independent RETURN records the action, version and reviewer but does not include a
bounded reason code for requested clarification. A later version may add an enumerated, version-bound reason and
show it to the author; free-text real-person data remains out of scope. Do not represent this AI-simulated walkthrough
as participant feedback, participant satisfaction, operational validation or legal certification.

## Production mirror

The public portfolio serves the browser-only view, with the local review service intentionally disabled. Mirror only
`web/decision-register/index.html` and `web/decision-register/register-ui.mjs` from the canonical source into the
corresponding public site paths `decision-register/index.html` and `decision-register/register-ui.mjs`, preserving
existing `review-hold.mjs`, legal content, styles and unrelated site assets. Verify actual production after deployment:
all six preset labels, changed role and unknown coverage, one genuine JSON export, mobile layout and service-disabled
message. This candidate does not deploy the portfolio or turn on the local review API publicly.
