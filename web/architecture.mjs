export const proof = {
  ledgertrace: {
    flow: [
      'Usage events + statement',
      'Exact integer arithmetic',
      'Idempotent append + SHA-256',
      'Reconcile or review',
    ],
    tests: '14 Node tests + independent SQLite WAL race',
    result: '35 attempts: four accepted, 31 duplicates. One invoice off by one cent; review.',
    security:
      'Account-isolated per-run journal. Chain detects edits relative to ' +
      'trusted head; no actual billing. PostgreSQL migration applied and SQL ' +
      'transaction test passed; website still runs an isolated per-request ' +
      'journal.',
    next:
      'Connect authenticated billing workflows to the tested Postgres append, ' +
      'add signed checkpoints and real contract/rate validation.',
  },
  patchproof: {
    flow: [
      'Public CVE ID + declared inventory',
      'NVD / KEV allowlist',
      'CPE + dependency graph',
      'Remediation gate',
    ],
    tests: '28 tests',
    result:
      'Observed NVD and official CISA mirror data. One direct match, one ' +
      'dependent; ambiguous applicability remains unknown.',
    security:
      'Only declared logical component IDs; no scanning or exploit execution. Unsupported CPE branches fail to REVIEW.',
    next:
      'Complete CPE semantics and vendor applicability; validate runtime ' +
      'dependency evidence and signed release approvals.',
  },
  adversesignal: {
    flow: [
      'Drug + adverse-event name',
      'FDA aggregate counts',
      'PRR / ROR + slice checks',
      'Review or withhold',
    ],
    tests: '18 tests',
    result:
      'Fictional demonstration: 11,000 reports, PRR 2 and ROR 2.25. Compound live API returned authentication error.',
    security:
      'Aggregate date buckets only; no patient records. Zero-count errors, ' +
      'inconsistent version or sparse cells do not become evidence.',
    next:
      'Configure free FDA key, independently reproduce signal, adjust for ' +
      'duplicate reporting and confounding; regulated validation.',
  },
  filingverifier: {
    flow: [
      'Issuer CIK + exact periods',
      'SEC companyfacts',
      'Normalized XBRL + BigInt',
      'Match / review / abstain',
    ],
    tests: '22 tests',
    result:
      'Actual SEC Apple FY2024 data: 36 accepted facts, nine filings, eight arithmetic matches and 19 abstentions.',
    security:
      'Fixed SEC endpoint, date/unit/accession checks, exact integer arithmetic; never treats restatement as fraud.',
    next:
      'Add XBRL contexts and precision metadata, filing-level source spans, ' +
      'more issuers and external accounting review.',
  },
  'mcp-firewall': {
    flow: [
      'Trusted identity + taint',
      'Tool / sink policy',
      'Scoped HMAC + nonce',
      'Allow / deny / review',
    ],
    tests: '17 tests',
    result:
      'Nine authored cases matched; 32 parallel same-token attempts in-process: one allowed, 31 replay denials.',
    security:
      'Public custom requests fail closed without trusted identity. No actual ' +
      'tool calls; durable nonce uniqueness not deployed.',
    next:
      'Authenticated transport and database replay race tests, real ' +
      'least-privilege tool adapters and secure content-bound approval.',
  },
  evaldiff: {
    flow: [
      'Paired truth + predictions',
      'Tango score / McNemar',
      'Recall + cost CI veto',
      'Release decision',
    ],
    tests: '28 tests',
    result:
      '1,600 synthetic pairs: accuracy 90% to 91.5%, but priority slice 90% to 85%; release BLOCK.',
    security:
      'Predeclared paired slices and unique case IDs; Tango nominal score limits ' +
      'and finite-sample paired loss bounds with Bonferroni adjustment.',
    next: 'Independently labelled held-out tasks, clustered inference, drift and versioned deployment controls.',
  },
  'chronicle-v2': {
    flow: [
      'Question + two dates',
      'Tenant ACL before rank',
      'BM25 + cosine / RRF',
      'Cited answer or abstain',
    ],
    tests: '15 tests',
    result:
      'Actual Supabase-seeded fictional policies: $250 as known in March 2026, ' +
      '$240 after correction; private RLS role tests isolate cross-tenant ' +
      'records.',
    security:
      'Fixed fictional demo identity; actual PostgreSQL pgvector search, ' +
      'explicit tenant scope, no private data. Independent RLS role tests ' +
      'passed; real user sessions are not exposed. Feature-hash vectors are ' +
      'lexical, not neural.',
    next:
      'Add authenticated ingestion, actual signed-user JWT end-to-end tests and ' +
      'a new independent government-policy benchmark.',
  },
  'gridshift-live': {
    flow: [
      'Historic VIC1 residuals',
      'NEMPulse + weather context',
      'Coverage / tail-risk checks',
      'Historical release veto',
    ],
    tests: '11 tests',
    result:
      'Historical 89/1,464 missed hours, 7/8 high-demand misses. Three provider responses verified separately.',
    security:
      'No dispatch/control; recent context not treated as trained reserve forecast. Malformed feeds fail closed.',
    next:
      'Multi-year blocked validation, weather-linked as-issued forecasts, ' +
      'rolling calibration and joint residual model.',
  },
  causalguard: {
    flow: [
      'Observed treatment + covariates',
      'Overlap and balance',
      'Stratified ATE / paired DiD',
      'Estimate or refuse',
    ],
    tests: '11 tests',
    result:
      '200 fictional observations: crude -26, adjusted +10 (Simpson reversal). Separate DiD fixture +4.',
    security:
      'Positivity and balance vetoes, independent units and assumptions disclosed. No clinical or real policy action.',
    next:
      'External dataset, preregistration, multidimensional propensity balance, ' +
      'sensitivity analyses and clustered uncertainty.',
  },
};
