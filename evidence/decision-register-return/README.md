# Decision Register — bounded reviewer clarification and mobile audit proof

**Local research only; simulated author/reviewer, not recruited human participants.** The previous simulated operator
walkthrough identified two practical gaps: an independent RETURN gave the author no reason for clarification, and the
actual expanded audit panel overflowed mobile because the long head hash did not wrap. This candidate is separate from
the browser-only status/hold-reason fix. No hosted database, real-person data, live publication or legal certification.

## Workflow change

A separate reviewer must select one of five predefined fictional clarification categories before clicking RETURN:
coverage/significant-effect evidence; program role/human reliance; personal-information categories; vendor/data/rules
version evidence; or source/disclosure rationale. No free text, real applicant data or reviewer-provided identity is
accepted. APPROVE still uses the existing exact request and cannot contain a return reason.

The server validates current expected version, role, independent reviewer, record scope and the bounded reason. A
successful return creates `returnReview` with `reasonCode`, server-owned `reviewerId`, `reviewedVersion`, `returnedVersion`,
`returnedAt`, and canonical hash of the reviewed scope. It is included in the hash-linked event projection. The original
author sees the reason and precise past version after reconnecting and while editing a newer intake. On resubmission, the
current return metadata clears; the historic RETURNED event retains the exact reason. The audit shows its label, and
exported JSON retains the explicit version/scope metadata. This does not automatically prove a clarification was resolved;
independent review remains necessary. The existing replay mechanism binds the reason to the original request hash and
idempotency key. Historical replay semantics and stale state checks remain unchanged.

## Real local verification

- 33/33 native PostgreSQL/HTTP acceptance checks. In addition to existing role scope, version, approval, replay, history,
  restart and outage checks, RETURN now rejects missing reason, arbitrary text, constructor key, array, spoofed identity,
  approval-with-reason, stale version, author and cross-workspace calls. No events added by invalid requests. Valid reason
  matches independent scope hash, reviewer and reviewed/returned versions; identical retry is replayed; changed reason
  with same key conflicts; changing the stored reason in an event invalidates the chain; resubmission clears only current
  metadata while history retains it.
- 15/15 targeted Decision Register units, including the prior exhaustive 5,832-case/fact matrix and explicit compatibility
  of a verified old projection lacking the new optional field. No database migration/DDL or rehash required. Existing
  records without `returnReview` remain readable/verifiable; new local clients must supply `reasonCode` for new RETURN
  requests. Server and review UI should be updated together. Historical events and exact old idempotent result snapshots
  are not rewritten. The old no-reason RETURN request format is intentionally obsolete for new requests.
- Actual Chromium + real native disposable SCRAM PostgreSQL at 1440×900 and 390×844. A scripted (not human) author created a
  fictional record, submitted; separate simulated reviewer selected a required clarification and returned it at v3 from
  reviewed v2; original author saw reason, edited vendor version, resubmitted, independent reviewer approved, author
  marked it recorded locally. Both completed seven events; verified audit retained the earlier return, current reason
  cleared, no credentials appeared in export or browser storage, temporary actor file removed. Zero browser exceptions or
  unexpected HTTP failures. Before the narrow CSS fix the mobile document overflowed to 673–695px at a 390px viewport;
  DOM geometry isolated the long `#chain-status` hash. `overflow-wrap:anywhere` now wraps it; measured document width is
  390px. No hidden overflow or evidence truncation.
- Previous browser-only status regression 24/24 observations and prior response-loss mock-browser regression at both
  viewports still pass. No external API, customer transaction, production environment or real participant involved.

The original evidence transcripts are retained here. The new actual-browser regression is additive in CI.

## Mirror / deployment boundary

After canonical source review, mirror the updated `web/decision-register/index.html`, `review-workflow.mjs`,
`review-workflow.css`, new `review-reasons.mjs`, and `governance/local-run.md` into corresponding public site's
`decision-register/` paths. Retain the earlier browser status patch and existing legal source/hold modules. The public
review service remains intentionally disabled; do not publish actual actors, a local token, a real database or a backend
endpoint. This candidate does not deploy either repository or hosted data.
