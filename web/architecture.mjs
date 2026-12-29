export const proof = {
  ledgertrace: {
    flow: [
      'Usage events + statement',
      'Exact integer arithmetic',
      'Idempotent append + SHA-256',
      'Reconcile or review',
    ],
    evidenceScope: 'Recorded SQLite WAL race and source tests',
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
    evidenceScope: 'Source applicability and dependency-boundary evidence',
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
    evidenceScope: 'Source aggregate-signal and slice evidence',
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
    evidenceScope: 'Source arithmetic and filing evidence',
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
    evidenceScope: 'Recorded mock authorization and replay evidence',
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
      'Intended coverage + absolute quality',
      'Paired accuracy / recall / cost',
      'Separate gates and final decision',
    ],
    evidenceScope: 'Offline reviewer workflow; separate historical model evaluation',
    result:
      'Bundled authored fixture: 1,600 synthetic pairs; separate historical model benchmark rejected ' +
      'an all-escalate comparator. This tool checks evidence; it does not run or deploy models.',
    security:
      'Explicit intended counts; fixed absolute recall, precision and specificity checks; separate paired ' +
      'Tango and loss confidence bounds. Invalid predictions block release.',
    next: 'Independently labelled held-out tasks, clustered inference, drift and versioned deployment controls.',
  },
  'chronicle-v2': {
    flow: [
      'Question + demo role + dates',
      'Tenant ACL before rank',
      'BM25 or guarded BGE-M3 / RRF',
      'Cited answer or abstain',
    ],
    evidenceScope: 'Local role-access regression and separate historical retrieval benchmark',
    result:
      'Public hides restricted records; leasing sees a fictional checklist; compliance sees the ' +
      'historical corrected $240 cap and fictional AML review. Prior independent 40/54 result unchanged.',
    security:
      'Role is an explicitly selected fictional demo view, not authentication. Exact fixture integrity, ' +
      'tenant, role and both dates enforced before retrieval or embeddings. No legacy vector RPC.',
    next:
      'Workers AI BGE-M3 binding pending hosted deployment. Unconfigured/offline runs use BM25 only. ' +
      'Validate new benchmark and authenticate real users separately before any deployment.',
  },
  'gridshift-live': {
    flow: [
      'Historic VIC1 residuals',
      'NEMPulse + weather context',
      'Coverage / tail-risk checks',
      'Historical release veto',
    ],
    evidenceScope: 'Historical reserve benchmark and source tests',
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
    evidenceScope: 'Authored causal-inference fixtures and limitations',
    result:
      '200 fictional observations: crude -26, adjusted +10 (Simpson reversal). Separate DiD fixture +4.',
    security:
      'Positivity and balance vetoes, independent units and assumptions disclosed. No clinical or real policy action.',
    next:
      'External dataset, preregistration, multidimensional propensity balance, ' +
      'sensitivity analyses and clustered uncertainty.',
  },
};
