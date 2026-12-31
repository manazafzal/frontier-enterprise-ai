# Decision Register — APP 1.7–1.9 disclosure workbench

## Purpose and boundary

The public Decision Register is a browser-only research instrument. It classifies **fictional
workflow assumptions**, never the suitability of an applicant, identity match,
money-laundering risk, approval, rejection, or an actual financial/tenancy action.
No personal information is requested or persisted. No provider call or
external tool action is made. Its browser export is marked unreviewed. The separate
loopback review service below persists only synthetic categorical assumptions and
local fictional actor aliases. It is not deployed on the public website.
Not legal advice or compliance certification; it does not prove an entity is an
APP entity, a reporting entity, or compliant.

## Regulatory anchor, checked 29 December 2026

- [Privacy Act 1988, Schedule 1, compilation in force 10 December 2026](https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original/epub/OEBPS/document_1/document_1.html):
  APP 1.7 sets conditional transparency duties: covered APP entity; its arranged
  program use making a decision or directly/materially enabling it; reasonably
  foreseeable significant effect on the individual's rights/interests; that individual's
  personal information used in the operation. APP 1.8 specifies kinds of personal
  information and decision categories for solely computer-made and materially
  informed human decisions; APP 1.9 includes failures/refusals and beneficial as
  well as adverse effects.
- [OAIC APP 1 Guidelines](https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information):
  paras 1.35–1.58, 1.67–1.73. Computer programs include rules, machine learning,
  general software and generative AI (1.46–1.47). Mere recording/word processing
  subsequent to an independent decision differs from software whose output
  materially influences a human decision (1.40, 1.48–1.54). A practical human override,
  genuine consideration of evidence and degree of reliance matter; human sign-off
  alone is insufficient to declare a workflow outside APP 1.7. Disclosures should
  be comprehensible and appropriately specific without business-sensitive detail.
- [AUSTRAC real estate designated services](https://www.austrac.gov.au/new-austrac/designated-services-newly-regulated-entities/real-estate-designated-services):
  distinguishes sale, acquisition or transfer of ownership-like interests in land
  (including certain leasehold interests **over 30 years**, excluding extensions,
  options and further terms) from ordinary leases of 30 years or less and limited
  contractual occupancy. Freehold property brokering in the course of business
  with an Australian geographical link is a designated-service example; both
  transaction parties may be customers. Different professional services may also
  be regulated. Do not infer scope simply from a business title.
- [AUSTRAC's commencement announcement](https://www.austrac.gov.au/news-and-media/media-release/anti-money-laundering-and-counter-terrorism-laws-cover-thousands-more-businesses):
  the expanded regime commenced 1 July 2026 for newly regulated designated
  services. [Use your real estate AML/CTF program](https://www.austrac.gov.au/industry-and-business/obligations-and-guidance/program-starter-kits/real-estate-program-starter-kit/step-2-use-your-real-estate-program)
  outlines CDD and customer lifecycle; exact timing and any exception require
  separate review, not this demo.
- [OAIC privacy guidance for AML/CTF reporting entities](https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/privacy-guidance-for-reporting-entities-under-the-anti-money-laundering-and-counter-terrorism-financing-act):
  otherwise-exempt small reporting entities/authorised agents are covered in relation
  to AML/CTF activities. That is not automatic whole-of-business coverage, nor does
  all AML activity trigger APP 1.7. Determine the entity/activity and all conditions.

## Executable model

`web/decision-register/register.mjs` defines six synthetic workflow cases with
explicit coverage, arranged use, personal information, significant effect,
program role and temporal applicability. User inputs are **enumerations of
hypothetical facts only**. No model or arbitrary text.

- A definitive negative criterion yields NOT_TRIGGERED on those assumptions
  only (other duties may remain).
- Unresolved conditions without a definitive negative criterion yield HOLD.
- All criteria positively assumed yield DISCLOSURE_REVIEW, with draft-only
  APP 1.8 categories and a mandatory human-review note.
- Changed program roles or data assumptions require the categories to be
  established by a reviewer; never invent applicant details.
- The fictional commercial lease and purchase onboarding scenarios show the
  separate AML question; the demo does not certify or calculate CDD/risk.
- A short claim-check menu is a fixed, source-mapped reference table, not live
  retrieval, generative legal advice or an LLM judgment. It includes uncertain
  scope and counterexamples about human review, short leases and privacy coverage.
- Existing Lease Evidence, Decree and Chronicle v2 are linked, not silently
  combined or replaced. The existing Chronicle strict benchmark remains separate
  from this walkthrough.

## Durable local review workflow

The separate `decision-register-local.mjs` service runs on loopback with a private
PostgreSQL schema. Use the [fictional governance pack](../web/decision-register/governance/governance-pack.md)
and [local operator guide](../web/decision-register/governance/local-run.md).

- Create a bounded fictional intake from the same six cases. All six explicit
  assumptions and fixed vendor/data/rule version labels are required.
- The existing APP classifier returns its original conditional outcome. A stricter
  workflow HOLD prevents review of any unknown assumption, a changed program role
  whose actual decision kind is unresolved, or new personal-information categories
  that the chosen fictional case cannot substantiate. Choose a matching case or
  obtain qualified review rather than inventing categories. No real applicant
  information can be entered.
- The authenticated fictional author submits the current version; a separately
  configured reviewer checks it and returns or approves. A dual-role actor cannot
  review their own record. The author can mark an independently approved version
  recorded locally; no real policy, tenancy decision or external publication occurs.
- Every material assumption/vendor/data/rule change increments the version,
  invalidates approval and reopens review. An unchanged edit is refused. The
  recorded approval binds the reviewer identity, exact scope hash and version.
- PostgreSQL holds the record projection, immutable append-only event history and
  actor/workspace-scoped idempotency ledger in one transaction. Row locks and a
  version check permit only one competing update; the idempotency unique key and
  transaction advisory lock prevent a duplicate write. Exact retry returns the
  original historical response, not a fresh mutation; the UI refreshes latest state.
- Every event stores canonical SHA-256 linked to the previous event and the full
  projected record. Export verifies continuity, sequence, current record integrity
  and head digest before returning a record. This is a tamper-evident chain, not a
  signature or independent timestamp. A privileged database administrator could
  replace the complete history; an independent trusted head is necessary to detect this.

### Trust and API boundaries

The disposable launcher creates a fresh database using SCRAM TCP authentication,
random distinct admin/runtime credentials, and random local bearer tokens. It never
prints passwords/tokens. The path of a mode-0600, temporary actor-token file is
shown to the operator, and the entire demo database and file are removed on exit.
The local server rejects public/remote database URLs and unsafe startup roles,
including database superuser, owner role membership, BYPASSRLS, broad data-access
roles or direct privileges to edit history. Authenticated server config alone
selects actor/workspace; a client cannot select these via body fields or headers.
The runtime DB role has transaction-local workspace/actor RLS as defence-in-depth,
not production identity isolation against theft of the runtime credentials.

Only loopback HTTP is supported, with Origin and Host checks. The trusted local
operator/OS user can access the demo processes and database files. Do not run on a
shared or untrusted host, reuse credentials, or enter an actual person’s details.
A production system still needs real identity lifecycle, secret management,
authorization and tenant isolation review, independent audit anchoring, monitored
retention/recovery and qualified legal/privacy review. Three external reviewer
walkthroughs are proposed, not performed; the [feedback log](../web/decision-register/governance/walkthrough-feedback.csv)
remains pending.

The API is rooted at `/api/decision-register/v1`. `/health` indicates local service
availability without disclosing credentials; all record/session endpoints require
an operator-provided bearer token. Requests are bounded JSON with exact fields.
Every mutation requires a unique `Idempotency-Key`; exact retry replays the recorded
response and changed key payload is a conflict. `expectedVersion` is mandatory for
updates and transitions. See the acceptance tests for executable request examples.

| Method and path | Operation |
|---|---|
| GET `/session` | Authenticated fictional actor/workspace/roles |
| GET `/records` or `/records/:id` | Scoped verified record read |
| POST `/records` | Create fictional intake |
| PATCH `/records/:id` | Full replacement of assumptions and version labels |
| POST `/records/:id/submit` | Author submits current draft |
| POST `/records/:id/review` | Independent reviewer approves or returns |
| POST `/records/:id/publish` | Author marks approved version recorded locally |
| GET `/records/:id/export` | Verified record, event chain and scope statement |

## Reproduce

```sh
npm ci
node --test tests/decision-register.test.mjs
npm run test:decision-register-db
python tests/decision-register-demo-smoke.py
python tests/decision-register-replay-browser.py /path/to/chromium
npm run demo:decision-register
```

Use locally installed PostgreSQL tools (`PG_BIN_DIR` and optionally `PG_SHARE_DIR`
if outside PATH). The launcher destroys the temporary database on exit; the HTTP
acceptance test uses separate disposable PostgreSQL. No hosted database is touched.
For a deliberate service restart experiment on a dedicated persistent local
research database, apply `migrations/decision-register.sql` once as its local
administrator, provision a separate password-protected login in
`decision_register_runtime`, and supply a loopback-only
`DECISION_REGISTER_DATABASE_URL` and private `DECISION_REGISTER_ACTORS` JSON array
(`id`, `workspace`, `roles`, random `token`) from protected local configuration.
Run `npm run start:decision-register`. Never place tokens/passwords in source, logs,
screenshots or a public environment. The acceptance suite verifies persistence
across actual HTTP server and database-pool restart while the local database survives.
The prior Phase 6 static-browser verification and exact historical evidence remain
under `evidence/phase6/`. The current repository browser regression is
`python tests/phase2-browser.py /path/to/chromium`; it uses the generic Frontier
local runtime, which intentionally marks the dedicated review service unavailable.

## Operational control envelope and bounded review admission

The dedicated local HTTP workflow now persists a versioned decisionObject:
scope, six hashed fictional declarations and fixture references, two conditional
category checks, missing evidence, exact completeness, observed reviewer capacity,
and conditional outcome. A separate simulated role approval is the ninth
checklist item. Until it binds the exact evidence digest, outcome remains HOLD;
classification is still an explicitly conditional preview, not a decision.

The transaction serializes admission per workspace and caps pending review
records at four. A lack of separately configured reviewer or exhausted
capacity records a durable CAPACITY_HELD event without consuming a place.
An evidence-complete capacity HOLD may retry on its latest version after
another review resolves or is reopened. Independent approval, return and
material reopen release occupancy. The queue is a bounded fictional workload,
not a measured human staffing service. Prior local histories remain verifiable;
legacy approvals cannot be used without an explicit reopen.

See the [seven named cases and exact reproduction pack](../evidence/decision-register-control/README.md)
for the input/output hashes, receipt excerpts, negative evidence, and residual
risks. Historical scenario campaign replay remains separate and unchanged.
