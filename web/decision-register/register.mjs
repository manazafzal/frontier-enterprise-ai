// Research-only classification over fictional, explicitly selected assumptions.
// This never rates, approves, rejects, or screens a person or a company.
export const SOURCES = Object.freeze({
  act: {
    title: 'Privacy Act 1988 — Schedule 1, APP 1.7–1.9',
    url: 'https://www.legislation.gov.au/C2004A03712/2026-12-10/2026-12-10/text/original' +
      '/epub/OEBPS/document_1/document_1.html',
    locator: 'Compilation in force 10 December 2026, Schedule 1',
  },
  oaic: {
    title: 'OAIC — APP 1 Guidelines',
    url: 'https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-priva' +
      'cy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-pe' +
      'rsonal-information',
    locator: 'Paras 1.35–1.58; 1.67–1.73 disclosure guidance',
  },
  austrac: {
    title: 'AUSTRAC — Real estate designated services',
    url: 'https://www.austrac.gov.au/new-austrac/designated-services-newly-regulated-ent' +
      'ities/real-estate-designated-services',
    locator: 'Defining real estate; exclusions; brokering services',
  },
  start: {
    title: 'AUSTRAC — AML/CTF expanded to new sectors',
    url: 'https://www.austrac.gov.au/news-and-media/media-release/anti-money-laundering-' +
      'and-counter-terrorism-laws-cover-thousands-more-businesses',
    locator: 'New designated-service obligations from 1 July 2026',
  },
  privacy: {
    title: 'OAIC — Privacy guidance for AML/CTF reporting entities',
    url: 'https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-governm' +
      'ent-agencies/organisations/privacy-guidance-for-reporting-entities-under-the-a' +
      'nti-money-laundering-and-counter-terrorism-financing-act',
    locator: 'Privacy Act coverage of AML/CTF reporting entities and authorised agents',
  },
  cdd: {
    title: 'AUSTRAC — Use your real estate AML/CTF program',
    url: 'https://www.austrac.gov.au/industry-and-business/obligations-and-guidance/prog' +
      'ram-starter-kits/real-estate-program-starter-kit/step-2-use-your-real-estate-p' +
      'rogram',
    locator: 'Customer lifecycle, CDD and exceptions',
  },
});
const F = 'fictional data only';
const defaults = {
  date: 'current',
  arranged: 'yes',
  appEntity: 'yes',
  personal: 'yes',
  significant: 'yes',
};
export const CASES = Object.freeze([
  {
    id: 'individual-lease',
    name: '01 / Individual commercial lease',
    subtitle: 'Spreadsheet gate · sole trader',
    story:
      'Harbour Example Realty considers a fictional sole trader for a three-year ' +
        'warehouse lease. A spreadsheet rule automatically removes an application from ' +
        'further consideration using personal guarantor and affordability evidence. ' +
        'Assume the refusal may materially affect the person’s access to premises and ' +
        'livelihood.',
    workflow: [
      'Application facts enter formula',
      'Formula removes application without human review',
      'No lease outcome is executed by this demo',
    ],
    assumptions: { ...defaults, role: 'sole' },
    data: [
      'Personal guarantor details',
      'Income/affordability information',
      'Contact and application details',
    ],
    kind: 'Suitability review and eligibility to progress an individual’s commercial tenancy application',
    tool: 'Spreadsheet formula / programmed rules',
    aml: 'Ordinary three-year lease: not a designated real-estate interest on these ' +
      'stated facts. Other designated services or legal obligations may exist.',
    amlCase: false,
  },
  {
    id: 'vendor-lease',
    name: '02 / Vendor-assisted tenancy',
    subtitle: 'Scored recommendation · personal guarantee',
    story:
      'A fictional leasing team procures a vendor suitability score for an applicant ' +
        'signing a personal guarantee. A reviewer has authority to reconsider and sees ' +
        'the source evidence, but the score is a key factor in whether the applicant ' +
        'progresses. Assume the result may materially affect that applicant.',
    workflow: [
      'Vendor prepares recommendation',
      'Reviewer examines sources, score and contrary evidence',
      'Human decides; demo produces no result about the person',
    ],
    assumptions: { ...defaults, role: 'substantial' },
    data: [
      'Applicant identification details',
      'Guarantor financial and reference information',
    ],
    kind: 'Human determination of whether an individual’s commercial lease application progresses',
    tool: 'Vendor scoring service and human review',
    aml: 'Ordinary short commercial tenancy here; procuring a screening service does ' +
      'not itself establish a designated real-estate AML service.',
    amlCase: false,
  },
  {
    id: 'company-lease',
    name: '03 / Company-only lease',
    subtitle: 'Rules · no personal information assumed',
    story:
      'A fictional incorporated tenant applies for a three-year office lease. A ' +
        'formula uses only company cash-flow totals and registered entity details, ' +
        'without processing information about an identifiable individual. No material ' +
        'effect on an individual is assumed. If a director or guarantor’s personal ' +
        'information is used, assess those facts separately.',
    workflow: [
      'Company-level commercial facts',
      'Company rules evaluate the application',
      'Human reviewer checks whether any individual is affected',
    ],
    assumptions: { ...defaults, personal: 'no', significant: 'no', role: 'sole' },
    data: ['No identifiable individual’s information on the stated assumptions'],
    kind: 'Company-level commercial tenancy review',
    tool: 'Programmed company-level rules',
    aml: 'Ordinary short lease is outside the real-estate definition for the selected designated-service example.',
    amlCase: false,
  },
  {
    id: 'aml-broker',
    name: '04 / Tranche 2 purchase onboarding',
    subtitle: 'Designated service · vendor-assisted CDD',
    story:
      'A fictional buyer’s agent agrees to locate and broker a freehold warehouse ' +
        'purchase. A vendor identity result and review flag inform an authorised ' +
        'human’s decision to proceed with onboarding. The reviewer checks mismatches ' +
        'and supporting evidence; a significant effect on an individual is assumed for ' +
        'this walkthrough, not presumed for all CDD.',
    workflow: [
      'Confirm whether designated service and coverage apply',
      'Verify identity and relevant source evidence per program',
      'Compliance officer reviews mismatch, risk, and next steps',
    ],
    assumptions: { ...defaults, role: 'substantial' },
    data: [
      'Identity details needed for relevant checks',
      'Verification outcomes',
      'Relevant ownership and control information',
    ],
    kind: 'Human decision informed by verification results on whether an individual can ' +
      'progress designated-service onboarding',
    tool: 'Vendor automated identity matching and rule-based flagging',
    aml: 'Brokering the purchase of freehold real estate in the course of business with ' +
      'an Australian geographical link is an example of a designated service. The ' +
      'expanded regime commenced 1 July 2026. Both transaction parties can be ' +
      'customers for designated brokering. Confirm CDD timing and any permissible ' +
      'exception with the responsible officer.',
    amlCase: true,
  },
  {
    id: 'clerical-ai',
    name: '05 / Administrative AI drafting',
    subtitle: 'LLM · records independent decision',
    story:
      'After a human independently decides a fictional lease review, an LLM formats ' +
        'already-finalised notes for internal administration. The tool never ' +
        'recommends or guides the decision and is not used to make any material ' +
        'decision. Information handling still needs review under applicable privacy ' +
        'obligations.',
    workflow: [
      'Human independently makes decision',
      'LLM formats already-finalised notes',
      'Human checks accuracy and records information handling',
    ],
    assumptions: { ...defaults, role: 'clerical' },
    data: ['Fictional internal notes'],
    kind: 'Administrative recording of an independently made decision',
    tool: 'LLM formatting only',
    aml: 'No designated service assumed for this example; re-check actual activities separately.',
    amlCase: false,
  },
  {
    id: 'uncertain-llm',
    name: '06 / Unverified AI reliance',
    subtitle: 'LLM summary · uncertain effect',
    story:
      'A fictional leasing officer reads an AI summary of customer references. The ' +
        'reviewer cannot establish whether the summary materially influenced the ' +
        'resulting decision or whether an individual’s rights or interests are ' +
        'significantly affected. The business has not verified APP entity status.',
    workflow: [
      'Identify source and data flow',
      'Obtain evidence of human reliance and practical override',
      'Resolve scope before any draft is used',
    ],
    assumptions: {
      ...defaults,
      appEntity: 'unknown',
      significant: 'unknown',
      role: 'unknown',
    },
    data: ['Fictional reference summaries; precise categories to confirm'],
    kind: 'Unverified AI-assisted commercial lease evaluation',
    tool: 'LLM synthesis with unknown practical influence',
    aml: 'Short lease assumed; if activities differ, determine designated-service applicability separately.',
    amlCase: false,
  },
]);
const tri = ['yes', 'no', 'unknown'];
const roles = ['sole', 'substantial', 'clerical', 'unknown'];
export const FIELD_NAMES = Object.freeze({
  appEntity: 'Is the entity covered for this activity?',
  arranged: 'Has the entity arranged for program use?',
  personal: 'Is personal information about an individual used?',
  significant: 'Could the decision significantly affect that individual?',
  role: 'What is the program’s actual decision-making role?',
  date: 'Which decision date applies?',
});
const meanings = {
  sole: 'Solely computer-made decision (APP 1.8(b)).',
  substantial:
    'Program materially informs human judgment (APP 1.8(c)); human review alone does not exclude disclosure.',
  clerical: 'Administrative use only, not making or materially informing the decision.',
  unknown: 'Practical role and reliance not established.',
};
export function classify(caseId, changes = {}) {
  const selected = CASES.find((item) => item.id === caseId);
  if (!selected) throw new Error('Unknown fictional case');
  const facts = { ...selected.assumptions, ...changes };
  if (
    Object.keys(facts).some((key) => !Object.hasOwn(FIELD_NAMES, key)) ||
    !['current', 'before', 'unknown'].includes(facts.date) ||
    !roles.includes(facts.role) ||
    !['appEntity', 'arranged', 'personal', 'significant'].every((key) =>
      tri.includes(facts[key]),
    )
  ) {
    throw new Error('Unsupported assumption');
  }
  const checks = [
    {
      label: 'Commencement: 10 Dec 2026',
      value: facts.date === 'current' ? 'yes' : facts.date === 'before' ? 'no' : 'unknown',
    },
    ...['appEntity', 'arranged', 'personal', 'significant'].map((key) => ({
      label: FIELD_NAMES[key],
      value: facts[key],
    })),
    {
      label: 'Program makes or substantially/directly informs decision',
      value: facts.role === 'unknown' ? 'unknown' : facts.role === 'clerical' ? 'no' : 'yes',
    },
  ];
  const answered = checks.map((c) => c.value);
  const status = answered.includes('no')
    ? 'NOT_TRIGGERED'
    : answered.includes('unknown')
      ? 'HOLD'
      : 'DISCLOSURE_REVIEW';
  const kind =
    facts.role === selected.assumptions.role
      ? selected.kind
      : 'Changed program role; confirm the actual decision kind before drafting.';
  const policy = {
    personalInformation:
      status === 'DISCLOSURE_REVIEW'
        ? facts.personal === 'yes' && selected.assumptions.personal !== 'yes'
          ? ['Personal information categories must be confirmed; no assumed collection']
          : selected.data
        : [],
    solelyComputerMade:
      status === 'DISCLOSURE_REVIEW' && facts.role === 'sole'
        ? kind
        : 'Not established by this scenario',
    materiallyInformed:
      status === 'DISCLOSURE_REVIEW' && facts.role === 'substantial'
        ? kind
        : 'Not established by this scenario',
    status: 'DRAFT — HUMAN REVIEW REQUIRED',
  };
  return {
    caseId,
    facts,
    checks,
    status,
    policy,
    roleMeaning: meanings[facts.role],
    reviewerAction:
      'Confirm legal coverage, real use, provenance and individual effect; obtain ' +
        'qualified human review before any disclosure or operational action.',
    context: F,
    disclosureOnly: true,
    sources: ['act', 'oaic', 'austrac', 'start', 'privacy', 'cdd'],
  };
}
export const CLAIMS = Object.freeze([
  {
    id: 'effective',
    claim: 'These additional APP privacy-policy disclosures commence on 10 December 2026.',
    verdict: 'SUPPORTED',
    rationale:
      'The commencement and OAIC guidance agree; the duty is conditional on the APP 1.7 criteria.',
    sources: ['act', 'oaic'],
  },
  {
    id: 'human',
    claim:
      'A human reviewer automatically removes a scored or AI-assisted decision from APP 1.7.',
    verdict: 'CONTRADICTED',
    rationale:
      'A program can substantially and directly inform the human decision. Review ' +
        'authority, reliance and actual influence matter.',
    sources: ['act', 'oaic'],
  },
  {
    id: 'leasing',
    claim:
      'Every ordinary short commercial lease creates a Tranche 2 real-estate designated-service obligation.',
    verdict: 'CONTRADICTED',
    rationale:
      'AUSTRAC excludes leases of 30 years or less from this real-estate definition; ' +
        'other designated services, facts or obligations may differ.',
    sources: ['austrac'],
  },
  {
    id: 'small',
    claim:
      'A small reporting entity must apply every APP requirement to every unrelated commercial activity.',
    verdict: 'CONTRADICTED',
    rationale:
      'If otherwise exempt, Privacy Act coverage extends to handling related to ' +
        'AML/CTF duties; assess other operations and exceptions separately.',
    sources: ['privacy'],
  },
  {
    id: 'entity',
    claim: 'The fictional business is an APP entity for every activity.',
    verdict: 'REVIEW',
    rationale:
      'Entity coverage cannot be established merely from a property or AML label. ' +
        'Confirm coverage and exemptions by activity.',
    sources: ['privacy', 'act'],
  },
]);
