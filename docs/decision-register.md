# Decision Register — APP 1.7–1.9 disclosure workbench

## Purpose and boundary

The Decision Register is a browser-only research instrument. It classifies **fictional
workflow assumptions**, never the suitability of an applicant, identity match,
money-laundering risk, approval, rejection, or an actual financial/tenancy action.
No personal information is requested or persisted. No provider call, backend, or
external tool action is made. Export is a local JSON record, marked unreviewed.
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

## Reproduce

```sh
node --test tests/decision-register.test.mjs
python evidence/phase6/verify-decision-browser.py
```

The browser test serves files from the local `web` directory only; select a
modern Chromium executable via CHROMIUM_PATH if needed. It checks 390×844,
1024×768 and 1440×900: scope switch, reset, claim result and JSON export, no
overflow, page errors or HTTP failures. Existing first-party routes are verified
by the parent integration gate. The static portfolio path may differ from the
Frontier local path.
