export const products = [
  [
    'filingverifier',
    'FilingVerifier',
    'Financial assurance',
    'Reconcile reported financial facts across filings, periods and units.',
    'SEC EDGAR',
    'assets/particle-v11/chronicle.webp',
    'GAAP reconciliation · exact arithmetic · accession evidence',
    {
      mode: 'live',
      cik: '320193',
      start: '2023-10-01',
      end: '2024-09-28',
      asOf: '2026-12-28',
      unit: 'USD',
    },
  ],
  [
    'gridshift-live',
    'GridShift Live',
    'Energy intelligence',
    'Stress-test the historical reserve gate and inspect recent battery and weather context.',
    'AEMO research · NEMPulse · Open-Meteo',
    'assets/particle-v11/gridshift.webp',
    'Holdout gate · residual tail risk · live context',
    { mode: 'live', region: 'VIC1' },
  ],
  [
    'causalguard',
    'CausalGuard',
    'Decision intelligence',
    'Test whether a claimed policy lift survives covariate and overlap checks.',
    'Observational inputs',
    'assets/particle-v11/metertrace.webp',
    'SMD · stratified ATE · difference-in-differences',
    { mode: 'fixture', method: 'ate' },
  ],
];

// Internal predecessor workbenches for reproducible flagship evidence; not advertised.
export const internalProducts = [
  [
    'mcp-firewall',
    'MCP-Firewall',
    'Agent security',
    'Prevent untrusted instructions from flowing into sensitive tools.',
    'Controlled test corpus',
    'assets/particle-v11/aegis.webp',
    'Taint tracking · allowlists · one-use HMAC approvals',
    { mode: 'fixture' },
  ],
  [
    'evaldiff',
    'Release Gate · EvalDiff',
    'Model assurance',
    'Review whether both models are usable before comparing accuracy, subgroup recall and cost.',
    'Paired prediction inputs',
    'assets/particle-v11/sentinel.webp',
    'Tango score · positive-case recall · paired loss uncertainty',
    { mode: 'fixture' },
  ],
  [
    'chronicle-v2',
    'Chronicle v2',
    'Enterprise retrieval',
    'Find the policy you were allowed to know at a specific point in time.',
    'Fictional policy corpus',
    'assets/particle-v11/chronicle.webp',
    'Demo role ACL · two dates · BM25 fallback / guarded BGE-M3',
    {
      mode: 'fixture',
      demoRole: 'public',
      query: 'commercial leasing inquiries public contact desk',
      validAt: '2026-12-28',
      knownAt: '2026-12-28',
    },
  ],
];

export const core = [
  ['ledgertrace', 'LedgerTrace', 'Integer-cents reconciliation · server upgrade'],
  ['labelforge', 'LabelForge', 'Annotation adjudication'],
];

export const ledger = [
  'ledgertrace',
  'LedgerTrace',
  'Financial infrastructure',
  'Charge only once, reconcile every cent and trace adjustments.',
  'Caller-supplied billing events or fictional fixture',
  'assets/particle-v11/metertrace.webp',
  'Integer-cents · idempotency · SHA-256 account chain',
  { mode: 'fixture' },
];
