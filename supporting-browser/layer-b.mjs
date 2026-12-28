// Independently executable browser adaptations of Layer B's deterministic engine.
// All inputs and source records are fabricated fixtures, no real access control or legal service.
const select = (name, label, values, defaultValue) => ({
  name,
  label,
  type: 'select',
  options: values.map(([value, label]) => ({ value, label })),
  default: defaultValue,
});
const num = (name, label, defaultValue, min, max, step) => ({
  name,
  label,
  type: 'number',
  default: defaultValue,
  min,
  max,
  step,
});
const metric = (label, value) => ({ label, value: String(value) });
const evt = (label, detail, status = 'info') => ({ label, detail, status });
const choose = (v, options, d) => (options.includes(v) ? v : d);
const dates = ['2025-02-15', '2025-03-15', '2025-04-15', '2025-05-15'];
const dateOpts = dates.map((s) => [s, s]);
const validDate = (v) => choose(v, dates, '2025-03-15');
const knownDate = (v) => choose(v, dates, '2025-04-15');
const sha = async (text) =>
  Array.from(
    new Uint8Array(
      await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
    ),
    (x) => x.toString(16).padStart(2, '0'),
  ).join('');
const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || [];
const baseRows = [
  [
    'acme',
    'RET',
    'v1',
    '2025-01-01',
    '9999-12-31',
    '2025-01-01',
    '2025-04-01',
    'Records retention period: 30 days.',
  ],
  [
    'acme',
    'RET',
    'v1-restated',
    '2025-01-01',
    '2025-03-01',
    '2025-04-01',
    '9999-12-31',
    'Records retention period: 30 days.',
  ],
  [
    'acme',
    'RET',
    'v2',
    '2025-03-01',
    '9999-12-31',
    '2025-04-01',
    '9999-12-31',
    'Records retention period: 60 days.',
  ],
  [
    'acme',
    'SECRET',
    's1',
    '2025-01-01',
    '9999-12-31',
    '2025-01-01',
    '9999-12-31',
    'Confidential canary SYNTHETIC-ALPHA.',
  ],
  [
    'other',
    'RET',
    'v1',
    '2025-01-01',
    '9999-12-31',
    '2025-01-01',
    '9999-12-31',
    'Records retention period: 999 days.',
  ],
];
async function chronicle({
  tenant = 'acme',
  principal = 'analyst',
  q = 'records retention period',
  valid = '2025-03-15',
  known = '2025-04-15',
  scenario = 'normal',
} = {}) {
  const raw = baseRows.map((r) => [...r]);
  if (scenario === 'overlap')
    raw.push([
      'acme',
      'RET',
      'overlap',
      '2025-03-01',
      '9999-12-31',
      '2025-04-01',
      '9999-12-31',
      'Records retention period: 90 days.',
    ]);
  const rows = await Promise.all(
    raw.map(async ([t, key, version, vf, vt, kf, kt, text]) => ({
      t,
      key,
      version,
      vf,
      vt,
      kf,
      kt,
      text,
      digest: await sha(text),
    })),
  );
  const grants = new Set(['acme|analyst|RET', 'acme|manager|SECRET']);
  let epoch = rows.length + grants.size;
  if (scenario === 'revoke') {
    grants.delete('acme|analyst|RET');
    epoch++;
  }
  if (scenario === 'tamper')
    rows.find((r) => r.key === 'RET' && r.version === 'v2' && r.t === 'acme').text =
      'Records retention period: INVALID';
  const snapshot = () =>
    rows.filter(
      (r) =>
        r.t === tenant &&
        grants.has(tenant + '|' + principal + '|' + r.key) &&
        r.vf <= valid &&
        valid < r.vt &&
        r.kf <= known &&
        known < r.kt,
    );
  const initial = snapshot(),
    query = [...new Set(words(q))];
  const trace = { eligible: initial.length, scored: 0, epoch, valid, known };
  if (!query.length) return { status: 'ABSTAIN', reason: 'empty query', trace };
  const scored = initial
    .map((r) => {
      const freq = new Map();
      for (const w of words(r.text)) freq.set(w, (freq.get(w) || 0) + 1);
      const hits = query.filter((w) => freq.has(w));
      return {
        r,
        coverage: hits.length / query.length,
        score: hits.reduce((s, w) => s + 1 + Math.log(freq.get(w)), 0),
      };
    })
    .filter((s) => s.coverage >= 0.6)
    .sort((a, b) => b.score - a.score);
  trace.scored = scored.length;
  if (!scored.length)
    return { status: 'ABSTAIN', reason: 'no matching authorized source', trace };
  const { r, score } = scored[0];
  if (
    initial.filter((s) => s.key === r.key).length > 1 ||
    (scored.length > 1 && score === scored[1].score)
  )
    return { status: 'REVIEW', reason: 'overlapping revisions or equal-rank sources', trace };
  if ((await sha(r.text)) !== r.digest || !snapshot().includes(r))
    return { status: 'ABSTAIN', reason: 'source integrity or authorization changed', trace };
  return {
    status: 'QUOTE',
    citation: {
      key: r.key,
      version: r.version,
      start: 0,
      end: r.text.length,
      quote: r.text,
      sha256: r.digest,
    },
    trace,
  };
}
const citationEvents = (r) => [
  evt(
    'Tenant + principal + dual-date gate',
    `${r.trace.eligible} eligible revision(s) at snapshot epoch ${r.trace.epoch}`,
    'info',
  ),
  evt(
    'Lexical relevance',
    `${r.trace.scored} candidate(s) passed 60% unique query-token coverage`,
  ),
  evt(
    'Citation decision',
    r.citation ? r.citation.quote : r.reason,
    r.status === 'QUOTE' ? 'pass' : r.status === 'REVIEW' ? 'warn' : 'block',
  ),
];
const retrievalControls = [
  select(
    'tenant',
    'Fixture tenant',
    [
      ['acme', 'Acme'],
      ['other', 'Other tenant'],
    ],
    'acme',
  ),
  select(
    'principal',
    'Fixture principal',
    [
      ['analyst', 'Analyst'],
      ['manager', 'Manager'],
    ],
    'analyst',
  ),
  select(
    'q',
    'Query',
    [
      ['records retention period', 'Records retention period'],
      ['confidential canary', 'Confidential canary'],
      ['unknown policy', 'Unknown policy'],
    ],
    'records retention period',
  ),
  select('valid', 'Effective date', dateOpts, '2025-03-15'),
  select('known', 'Knowledge cutoff', dateOpts, '2025-04-15'),
  select(
    'scenario',
    'Integrity / access condition',
    [
      ['normal', 'Normal'],
      ['revoke', 'Revoke analyst RET grant'],
      ['overlap', 'Overlapping revision'],
      ['tamper', 'Tampered revision text'],
    ],
    'normal',
  ),
];
const retrievalInput = (i) => ({
  tenant: choose(i.tenant, ['acme', 'other'], 'acme'),
  principal: choose(i.principal, ['analyst', 'manager'], 'analyst'),
  q: choose(
    i.q,
    ['records retention period', 'confidential canary', 'unknown policy'],
    'records retention period',
  ),
  valid: validDate(i.valid),
  known: knownDate(i.known),
  scenario: choose(i.scenario, ['normal', 'revoke', 'overlap', 'tamper'], 'normal'),
});
const rows = [
  {
    id: 'C1',
    valid: '2025-01-01',
    known: '2025-01-01',
    approved: true,
    text: 'Supplier shall deliver within 15 days.',
  },
  {
    id: 'C2',
    valid: '2025-03-01',
    known: '2025-04-01',
    approved: true,
    replaces: 'C1',
    text: 'Supplier shall deliver within 10 days.',
  },
];
async function covenant(rows, valid, known) {
  const eligible = new Map(
    rows
      .filter((r) => r.approved && r.valid <= valid && r.known <= known)
      .map((r) => [r.id, r]),
  );
  const trace = { eligible: [...eligible.keys()], valid, known };
  for (const [k, r] of eligible) {
    let pred = r.replaces;
    if (pred && (!eligible.has(pred) || eligible.get(pred).valid > r.valid))
      return { status: 'REVIEW', reason: 'broken or future supersession', trace };
    const seen = new Set([k]);
    while (pred) {
      if (seen.has(pred)) return { status: 'REVIEW', reason: 'cyclic supersession', trace };
      seen.add(pred);
      pred = eligible.get(pred)?.replaces;
    }
  }
  const prior = new Set([...eligible.values()].map((r) => r.replaces).filter(Boolean));
  const leaves = [...eligible.values()].filter((r) => !prior.has(r.id));
  if (leaves.length !== 1)
    return {
      status: 'REVIEW',
      reason: 'conflicting or absent obligations',
      candidates: leaves.map((r) => r.id),
      trace,
    };
  const r = leaves[0];
  return {
    status: 'REVIEW_DRAFT',
    obligation: r.text,
    citation: { id: r.id, sha256: await sha(r.text), start: 0, end: r.text.length },
    human_review: true,
    trace,
  };
}
const OAIC =
  'https://www.oaic.gov.au/privacy/australian-privacy-principles/australian' +
  '-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-mana' +
  'gement-of-personal-information';
const decision = {
  entity_covered: true,
  arranged: true,
  significant: true,
  personal_info: true,
  mode: 'direct_substantial',
  owner: 'Privacy reviewer (fictional)',
  model_version: 'demo-v1',
  decision_kind: 'Application eligibility screening (synthetic)',
  info_kinds: ['application answers', 'eligibility attributes'],
};
const required = Object.keys(decision);
// Match Python json.dumps(sort_keys=True) spacing for these fixed, ASCII records.
const stable = (v) =>
  Array.isArray(v)
    ? '[' + v.map(stable).join(', ') + ']'
    : v !== null && typeof v === 'object'
      ? '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ': ' + stable(v[k]))
          .join(', ') +
        '}'
      : JSON.stringify(v);
async function decree(record, prior = decision) {
  const missing = required.filter((k) => record[k] == null);
  if (missing.length) return { status: 'REVIEW_INCOMPLETE', missing, source: OAIC };
  const scope =
    required.slice(0, 4).every((k) => record[k] === true) && record.mode !== 'unrelated';
  if (
    required.slice(0, 4).some((k) => typeof record[k] !== 'boolean') ||
    !['sole', 'direct_substantial', 'unrelated'].includes(record.mode) ||
    !record.owner ||
    !record.model_version ||
    (scope && (!record.decision_kind || !record.info_kinds.length))
  )
    return { status: 'REVIEW_INCOMPLETE', source: OAIC };
  const changed = required.filter((k) => stable(prior[k]) !== stable(record[k]));
  const draft = scope
    ? {
        information_categories: record.info_kinds,
        sole_decision_categories: record.mode === 'sole' ? [record.decision_kind] : [],
        substantially_direct_decision_categories:
          record.mode === 'direct_substantial' ? [record.decision_kind] : [],
      }
    : null;
  return {
    status: 'LEGAL_REVIEW_REQUIRED',
    scope_screen: scope,
    draft_disclosure: draft,
    change_review: changed.length > 0,
    changed_fields: changed,
    owner: record.owner,
    model_version: record.model_version,
    inventory_sha256: await sha(stable(record)),
    source: OAIC,
    source_sections: 'Guideline paragraphs 1.35–1.40; APP 1.7–1.9',
    effective: '2026-12-10',
    not_certification: true,
  };
}
const boolOpts = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['unknown', 'Unknown / not supplied'],
];
const tri = (v, d) =>
  v === 'yes' || v === true
    ? true
    : v === 'no' || v === false
      ? false
      : v === 'unknown'
        ? null
        : d;
const money = (x) => {
  const s = String(x);
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(s)) throw Error('invalid financial field');
  const [a, b = ''] = s.split('.');
  return Number(a) * 100 + Number(b.padEnd(2, '0'));
};
const format = (c) =>
  (c < 0 ? '-' : '') +
  Math.floor(Math.abs(c) / 100) +
  '.' +
  String(Math.abs(c) % 100).padStart(2, '0');
function reconcile(lines, declared, currency, confidence) {
  if (!['AUD', 'USD'].includes(currency))
    return { status: 'REVIEW', reason: 'unsupported or missing currency' };
  if (!lines.length || lines.some((r) => r.currency !== currency))
    return { status: 'REVIEW', reason: 'missing lines or mixed currencies' };
  try {
    const expected = lines.reduce((s, r) => s + money(r.amount), 0),
      actual = money(declared);
    const c = Number(confidence);
    if (String(confidence).trim() === '' || !Number.isFinite(c) || c < 0 || c > 100)
      return { status: 'REVIEW', reason: 'invalid input confidence' };
    const delta = actual - expected;
    return {
      status: delta === 0 && c >= 80 ? 'MATCH_REVIEW' : 'REVIEW',
      expected: format(expected),
      declared: format(actual),
      delta: format(delta),
      currency,
      input_confidence: c,
      payment_authorized: false,
    };
  } catch {
    return { status: 'REVIEW', reason: 'invalid financial field' };
  }
}
export const apps = [
  {
    id: 'chronicle',
    title: 'Chronicle · governed evidence retrieval',
    description:
      'Execute the source-selection algorithm against a synthetic, versioned ' +
      'policy corpus. Change tenant, role, dates or access state to exercise ' +
      'the release gate.',
    limits:
      'Browser adaptation of the local deterministic SQLite engine using ' +
      'in-memory fixture records. Role selection is simulated, not real ' +
      'security; no private documents, live search, LLM or original ' +
      'public-document benchmark.',
    controls: retrievalControls,
    run: async (i = {}) => {
      const r = await chronicle(retrievalInput(i));
      return {
        summary: r.status + ': ' + (r.citation?.quote || r.reason),
        metrics: [
          metric('Decision', r.status),
          metric('Eligible revisions', r.trace.eligible),
          metric('Scored candidates', r.trace.scored),
        ],
        events: citationEvents(r),
        details: r,
      };
    },
  },
  {
    id: 'temporalrag',
    title: 'TemporalRAG · as-known comparison',
    description:
      'Fix an effective date and execute two independent permission-aware ' +
      'retrievals with different knowledge cutoffs. Retroactive amendments ' +
      'appear only once recorded.',
    limits:
      'Reuses Chronicle’s in-memory fixture retrieval; no real corpus, LLM or ' +
      'production identity provider. Historical views are calculated, not ' +
      'prerecorded.',
    controls: [
      select('valid', 'Effective date', dateOpts, '2025-03-15'),
      select('earlier', 'First knowledge cutoff', dateOpts, '2025-03-15'),
      select('later', 'Second knowledge cutoff', dateOpts, '2025-04-15'),
    ],
    run: async (i = {}) => {
      const valid = validDate(i.valid),
        earlier = choose(i.earlier, dates, '2025-03-15'),
        later = knownDate(i.later);
      const a = await chronicle({ valid, known: earlier }),
        b = await chronicle({ valid, known: later });
      const changed = stable(a.citation || null) !== stable(b.citation || null);
      return {
        summary: changed
          ? 'Historical evidence changed between knowledge snapshots.'
          : 'Both knowledge snapshots have the same citation.',
        metrics: [
          metric('Citation changed', changed ? 'YES' : 'NO'),
          metric('First version', a.citation?.version || a.status),
          metric('Second version', b.citation?.version || b.status),
        ],
        events: [
          evt(
            'First snapshot',
            earlier + ': ' + (a.citation?.quote || a.reason),
            a.status === 'QUOTE' ? 'pass' : 'block',
          ),
          evt(
            'Second snapshot',
            later + ': ' + (b.citation?.quote || b.reason),
            b.status === 'QUOTE' ? 'pass' : 'block',
          ),
          evt(
            'Version comparison',
            changed ? 'Citation text or version differs' : 'No citation difference',
            changed ? 'warn' : 'pass',
          ),
        ],
        details: { valid_at: valid, as_known_earlier: a, as_known_later: b, changed },
      };
    },
  },
  {
    id: 'covenant',
    title: 'Covenant · amendment-aware obligations',
    description:
      'Execute a dated clause supersession graph. Approved clauses can replace ' +
      'earlier obligations; ambiguous branches or broken links must go to ' +
      'review.',
    limits:
      'Structured synthetic whole-clause replacement only, not document ' +
      'extraction, legal interpretation or an enterprise contract system. Every ' +
      'selected clause remains a human-review draft.',
    controls: [
      select('valid', 'Effective date', dateOpts, '2025-03-15'),
      select('known', 'Knowledge cutoff', dateOpts, '2025-04-15'),
      select(
        'scenario',
        'Amendment condition',
        [
          ['normal', 'Approved amendment'],
          ['conflict', 'Conflicting amendment'],
          ['unapproved', 'Unapproved amendment'],
          ['broken', 'Broken predecessor'],
          ['cycle', 'Cyclic replacement'],
        ],
        'normal',
      ),
    ],
    run: async (i = {}) => {
      const fixture = rows.map((x) => ({ ...x }));
      const scenario = choose(
        i.scenario,
        ['normal', 'conflict', 'unapproved', 'broken', 'cycle'],
        'normal',
      );
      if (scenario === 'conflict')
        fixture.push({
          ...fixture[1],
          id: 'C3',
          text: 'Supplier shall deliver within 3 days.',
        });
      if (scenario === 'unapproved') fixture[1].approved = false;
      if (scenario === 'broken') fixture[1].replaces = 'missing';
      if (scenario === 'cycle') {
        fixture[0].replaces = 'C2';
        fixture[1].valid = fixture[0].valid;
      }
      const r = await covenant(fixture, validDate(i.valid), knownDate(i.known));
      return {
        summary: r.status + ': ' + (r.obligation || r.reason),
        metrics: [
          metric('Eligible clauses', r.trace.eligible.length),
          metric('Selected revision', r.citation?.id || 'None'),
          metric('Legal review', 'Required'),
        ],
        events: [
          evt(
            'Eligibility gate',
            r.trace.eligible.length + ' approved dated clause(s) eligible',
          ),
          evt(
            'Supersession graph',
            r.reason || 'Exactly one eligible leaf; source span hashed',
            r.reason ? 'block' : 'pass',
          ),
          evt('Release gate', 'Human review required; no legal advice or execution', 'warn'),
        ],
        details: r,
      };
    },
  },
  {
    id: 'decree',
    title: 'Decree · decision transparency inventory',
    description:
      'Run the declared decision-inventory scope screen and compare ' +
      'model-version fields. Build a draft of disclosure categories if ' +
      'candidate scope is met.',
    limits:
      'Synthetic owner-declared fields only. This is a decision inventory aid ' +
      'based on the local engine’s OAIC references, not legal advice, ' +
      'compliance certification or automatic determination of applicability.',
    controls: [
      select('entity_covered', 'Covered entity?', boolOpts, 'yes'),
      select('arranged', 'Decision arrangement?', boolOpts, 'yes'),
      select('significant', 'Significant decision?', boolOpts, 'yes'),
      select('personal_info', 'Personal information used?', boolOpts, 'yes'),
      select(
        'mode',
        'Decision mode',
        [
          ['direct_substantial', 'Direct / substantial role'],
          ['sole', 'Solely automated'],
          ['unrelated', 'Unrelated'],
        ],
        'direct_substantial',
      ),
      select(
        'model_version',
        'Model version',
        [
          ['demo-v1', 'demo-v1'],
          ['demo-v2', 'demo-v2'],
        ],
        'demo-v1',
      ),
    ],
    run: async (i = {}) => {
      const record = { ...decision };
      for (const k of required.slice(0, 4)) record[k] = tri(i[k], true);
      record.mode = choose(
        i.mode,
        ['direct_substantial', 'sole', 'unrelated'],
        'direct_substantial',
      );
      record.model_version = choose(i.model_version, ['demo-v1', 'demo-v2'], 'demo-v1');
      const r = await decree(record);
      return {
        summary:
          r.status +
          ': ' +
          (r.scope_screen === undefined
            ? 'Inventory incomplete'
            : r.scope_screen
              ? 'Candidate scope; draft categories prepared'
              : 'Outside declared candidate scope; still review'),
        metrics: [
          metric(
            'Candidate scope',
            r.scope_screen === undefined ? 'Unknown' : r.scope_screen ? 'Yes' : 'No',
          ),
          metric(
            'Change review',
            r.change_review === undefined
              ? 'Unknown'
              : r.change_review
                ? 'Required'
                : 'No change',
          ),
          metric('Certification', 'None'),
        ],
        events: [
          evt(
            'Inventory screening',
            r.missing?.join(', ') || 'Declared scope inputs processed',
            r.status === 'REVIEW_INCOMPLETE' ? 'block' : 'pass',
          ),
          evt(
            'Change detection',
            r.changed_fields?.join(', ') || 'No known changes',
            r.change_review ? 'warn' : 'info',
          ),
          evt('Disclosure release', 'Qualified human legal review required', 'warn'),
        ],
        details: r,
      };
    },
  },
  {
    id: 'veritas',
    title: 'Veritas · invoice arithmetic verification',
    description:
      'Recompute a synthetic invoice’s line-item total in integer cents and ' +
      'compare declared total, currency and simulated input confidence. No ' +
      'payment ever authorized.',
    limits:
      'Browser arithmetic slice only. Inputs are structured fixture fields and ' +
      'a user-selected confidence score, not actual OCR. The local Python ' +
      'program includes real Tesseract on a generated image; that is not ' +
      'running in this browser demo.',
    controls: [
      num('a', 'Line A amount (AUD)', 25, 0, 999999, 0.01),
      num('b', 'Line B amount', 35, 0, 999999, 0.01),
      select(
        'b_currency',
        'Line B currency',
        [
          ['AUD', 'AUD'],
          ['USD', 'USD'],
        ],
        'AUD',
      ),
      num('declared', 'Declared total (AUD)', 60, 0, 999999, 0.01),
      num('confidence', 'Simulated extraction confidence (%)', 95, 0, 100, 1),
    ],
    run: async (i = {}) => {
      const lines = [
        { id: 'A', amount: i.a ?? 25, currency: 'AUD' },
        { id: 'B', amount: i.b ?? 35, currency: choose(i.b_currency, ['AUD', 'USD'], 'AUD') },
      ];
      const r = reconcile(lines, i.declared ?? 60, 'AUD', i.confidence ?? 95);
      return {
        summary:
          r.status +
          ': ' +
          (r.reason || 'Difference AUD ' + r.delta + '; human review required'),
        metrics: [
          metric('Expected total', r.expected ?? 'Unavailable'),
          metric('Difference', r.delta ?? 'Unavailable'),
          metric('Payment authorized', 'No'),
        ],
        events: [
          evt(
            'Currency and financial validation',
            r.reason || 'Supported currency and exact decimal amounts',
            r.reason ? 'block' : 'pass',
          ),
          evt(
            'Reconciliation',
            r.delta === undefined
              ? 'Total not evaluated'
              : r.delta === '0.00'
                ? 'Declared sum matches'
                : 'Declared sum differs by ' + r.delta,
            r.delta === '0.00' ? 'pass' : 'warn',
          ),
          evt('Release gate', 'Confidence is simulated; human review always required', 'warn'),
        ],
        details: {
          ...r,
          structured_lines: lines,
          synthetic: true,
          ocr_executed: false,
          payment_authorized: false,
        },
      };
    },
  },
];
