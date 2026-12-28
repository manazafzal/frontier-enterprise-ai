// Browser-native controlled demonstrations; no production data or actions.
// Derived from deep-v1/layer-e/layer_e.py. Each run computes locally from inputs.
const num = (v, d, min, max) =>
  Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Number(v) : d));
const checked = (v) => v === true || v === 'true';
const select = (name, label, values, def) => ({
  name,
  label,
  type: 'select',
  options: values.map((v) => ({ value: v, label: v })),
  default: def,
});
const number = (name, label, def, min, max, step = 1) => ({
  name,
  label,
  type: 'number',
  default: def,
  min,
  max,
  step,
});
const checkbox = (name, label, def) => ({ name, label, type: 'checkbox', default: def });
const event = (label, detail, status = 'info') => ({ label, detail, status });
const metric = (label, value) => ({ label, value: String(value) });
const app = (id, title, description, limits, controls, run) => ({
  id,
  title,
  description,
  limits:
    'Browser-native executable slice of the documented controlled Python system. ' + limits,
  controls,
  run: async (inputs = {}) => run(inputs),
});

export function lineage({ fault = 'currency', repair = true, reviewer = 'independent' } = {}) {
  const clean = [{ id: '001', amount: 120, currency: 'AUD' }],
    next = { id: '002', amount: 50, currency: 'AUD' };
  const batch =
    fault === 'currency'
      ? [{ ...next, currency: 'USD' }]
      : fault === 'missing field'
        ? [{ id: '002', amount: 50 }]
        : fault === 'duplicate ID'
          ? [next, { ...next }]
          : fault === 'amount range'
            ? [{ ...next, amount: 100000 }]
            : [next];
  const valid = (rows) =>
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.every(
      (r) =>
        Object.keys(r).sort().join() === 'amount,currency,id' &&
        typeof r.id === 'string' &&
        Number.isFinite(r.amount) &&
        r.amount >= 0 &&
        r.amount < 100000 &&
        r.currency === 'AUD',
    ) &&
    new Set(rows.map((r) => r.id)).size === rows.length;
  const good = valid(batch);
  const nodes = ['source', 'features', 'index', 'reports'];
  const events = [
    event(
      'Baseline published',
      'Valid AUD source, feature, index and report versions ready.',
      'pass',
    ),
  ];
  events.push(
    event(
      'Incoming validation',
      good
        ? 'Batch contract satisfied.'
        : 'Invalid or duplicate values: quarantined; downstream reads blocked.',
      good ? 'pass' : 'block',
    ),
  );
  let state = good ? 'READY' : 'STALE',
    version = good ? 'v2' : 'v1',
    recovery = 'Not needed';
  if (!good && checked(repair)) {
    events.push(
      event(
        'Stage repaired batch',
        'Explicitly links replacement to quarantined batch.',
        'info',
      ),
    );
    if (reviewer === 'independent' && valid([next])) {
      state = 'READY';
      version = 'v2-repair';
      recovery = 'Approved';
      events.push(
        event(
          'Approve and publish',
          'Distinct reviewer approved; quarantine superseded and all dependencies rebuilt.',
          'pass',
        ),
      );
    } else {
      recovery = 'Denied: same operator';
      events.push(
        event(
          'Approve and publish',
          'Repair blocked: submitter cannot approve their own replacement.',
          'block',
        ),
      );
    }
  }
  return {
    summary:
      state === 'READY' ? 'READY · index access allowed' : 'STALE · index access denied',
    metrics: [
      metric('Original validation', good ? 'PASS' : 'QUARANTINE'),
      metric('Final dependencies', state),
      metric('Recovery', recovery),
    ],
    events,
    details: {
      clean,
      incoming: batch,
      repair: !good && checked(repair) ? [next] : null,
      nodes: nodes.map((node) => ({ node, state, version })),
      initialAccessBlocked: !good,
    },
  };
}

function similarity(a, b) {
  a = a.normalize('NFKC').toLowerCase();
  b = b.normalize('NFKC').toLowerCase();
  if (!a.length && !b.length) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
    prev = row;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}
export function meridian({
  recordA = 'Atlas Logistics',
  recordB = 'Atlas Logistic',
  stable = 'match',
  postcode = true,
  tenant = 'same',
  threshold = 0.85,
  reviewer = true,
} = {}) {
  const name = similarity(String(recordA).slice(0, 150), String(recordB).slice(0, 150));
  const id = Number(stable === 'match'),
    zip = Number(checked(postcode));
  // Explicit illustrative logistic score. Not the fitted sklearn model or calibrated probability.
  const score = 1 / (1 + Math.exp(-(-4 + 2.5 * name + 2.8 * id + 1.1 * zip)));
  const cutoff = num(threshold, 0.85, 0.5, 0.99);
  let decision = 'REJECT',
    why = 'Score below review band';
  if (tenant !== 'same') {
    why = 'Tenant scope mismatch';
    decision = 'BLOCK';
  } else if (stable === 'conflict') {
    why = 'Conflicting stable identifiers';
    decision = 'BLOCK';
  } else if (score >= cutoff && id && zip && checked(reviewer)) {
    decision = 'MERGE';
    why = 'Threshold, ID, postcode and reviewer all satisfied';
  } else if (score >= 0.4 || stable === 'match') {
    decision = 'REVIEW';
    why = 'Needs stronger evidence or distinct review';
  }
  const merged = decision === 'MERGE';
  return {
    summary: decision + ' · ' + why,
    metrics: [
      metric('Illustrative match score', score.toFixed(3)),
      metric('Name similarity', name.toFixed(3)),
      metric('Threshold', cutoff.toFixed(2)),
    ],
    events: [
      event(
        'Scope and identity checks',
        tenant === 'same' && stable !== 'conflict'
          ? 'No hard conflict'
          : 'Scope or identifier conflict',
        decision === 'BLOCK' ? 'block' : 'pass',
      ),
      event('Decision', why, merged ? 'pass' : decision === 'REVIEW' ? 'warn' : 'block'),
      event(
        'Reversible journal',
        merged ? 'Merge applied in memory and undo simulated.' : 'No merge written.',
        merged ? 'pass' : 'info',
      ),
    ],
    details: {
      features: { name, id, zip },
      weights: [-4, 2.5, 2.8, 1.1],
      initialComponent: ['A'],
      mergedComponent: merged ? ['A', 'B'] : ['A'],
      afterUndo: ['A'],
    },
  };
}

const rng = (seed) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function coupon(seed, defect, cond) {
  const random = rng(seed);
  let a = Array.from({ length: 48 }, (_, y) =>
    Array.from({ length: 48 }, (_, x) =>
      Math.max(
        0,
        Math.min(
          1,
          0.55 +
            (random() - 0.5) * 0.12 -
            (defect && y >= 20 && y < 25 && x >= 9 && x < 34 ? 0.22 : 0),
        ),
      ),
    ),
  );
  if (cond === 'glare') a = a.map((row) => row.map((v, x) => (x < 24 ? 0.98 : v)));
  if (cond === 'blur')
    for (let k = 0; k < 3; k++)
      a = a.map((row, y) =>
        row.map((_, x) => {
          let s = 0,
            n = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              if (a[y + dy]?.[x + dx] !== undefined) {
                s += a[y + dy][x + dx];
                n++;
              }
            }
          return s / n;
        }),
      );
  return a;
}
function feature(a) {
  const pixels = a.flat(),
    avg = pixels.reduce((s, v) => s + v, 0) / pixels.length;
  const sd = Math.sqrt(pixels.reduce((s, v) => s + (v - avg) ** 2, 0) / pixels.length);
  let grad = 0;
  for (let y = 1; y < 48; y++)
    for (let x = 0; x < 48; x++) grad += Math.abs(a[y][x] - a[y - 1][x]);
  return {
    sd,
    gradient: grad / (47 * 48),
    saturation: pixels.filter((v) => v > 0.95).length / pixels.length,
    mean: avg,
  };
}
export function surface({ condition = 'blur', seed = 501, defect = true, guard = true } = {}) {
  seed = Math.round(num(seed, 501, 1, 10000));
  const pixels = coupon(seed, checked(defect), condition),
    f = feature(pixels);
  const clean = Array.from({ length: 30 }, (_, i) =>
    feature(coupon(i + 300, false, 'nominal')),
  );
  const g = clean.map((x) => x.gradient).sort((a, b) => a - b),
    low = g[0] * 0.85,
    high = g.at(-1) * 1.2;
  const sdLimit =
    clean
      .map((x) => x.sd)
      .sort((a, b) => a - b)
      .at(-1) * 1.13;
  const quality = f.gradient >= low && f.gradient <= high && f.saturation <= 0.15;
  const score = f.sd / sdLimit;
  const decision = checked(guard) && !quality ? 'REVIEW' : score >= 1 ? 'FAIL' : 'PASS';
  return {
    summary:
      decision +
      ' · ' +
      (quality
        ? 'Acquisition features inside reference bounds'
        : 'Acquisition shift detected'),
    metrics: [
      metric('Texture deviation', f.sd.toFixed(4)),
      metric('Mean gradient', f.gradient.toFixed(4)),
      metric('Saturated fraction', (100 * f.saturation).toFixed(1) + '%'),
    ],
    events: [
      event('Fresh synthetic coupon', condition + ' acquisition, seed ' + seed, 'info'),
      event(
        'Quality gate',
        quality
          ? 'Reference bounds satisfied'
          : 'Gradient or saturation outside reference bounds',
        quality ? 'pass' : 'warn',
      ),
      event(
        'Disposition',
        decision + (checked(defect) ? ' · injected defect present' : ' · no injected defect'),
        decision === 'REVIEW'
          ? 'warn'
          : decision === 'PASS' && checked(defect)
            ? 'block'
            : decision === 'FAIL'
              ? 'block'
              : 'pass',
      ),
    ],
    details: {
      pixels: pixels.map((row) => row.map((v) => +v.toFixed(3))),
      features: f,
      reference: { low, high, sdLimit },
      score,
      syntheticTruth: { defect: checked(defect) },
      guard: checked(guard),
    },
  };
}

export function harbor({ capacity = 8, strict = false } = {}) {
  capacity = Math.round(num(capacity, 8, 0, 15));
  strict = checked(strict);
  const due = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
    priority = [4, 2, 5, 1, 7, 3, 2, 6, 4, 1, 2, 8];
  const cap = [Math.floor(capacity / 2), Math.ceil(capacity / 2)],
    memo = new Map();
  // Exact exhaustive state dynamic programming (not scipy MILP), equivalent fixture/objective.
  function solve(i, a, b) {
    if (i === 12) return { score: 0, assignment: [] };
    const key = [i, a, b].join();
    if (memo.has(key)) return memo.get(key);
    let best = strict ? null : solve(i + 1, a, b);
    for (let t = 0; t <= due[i]; t++) {
      if ((t === 0 ? a : b) <= 0) continue;
      const tail = solve(i + 1, a - Number(t === 0), b - Number(t === 1));
      if (tail) {
        const candidate = {
          score: tail.score + priority[i] - 0.1 * t,
          assignment: [[i, t], ...tail.assignment],
        };
        if (!best || candidate.score > best.score + 1e-9) best = candidate;
      }
    }
    memo.set(key, best);
    return best;
  }
  const result = solve(0, ...cap),
    slots = [...cap],
    fifo = [];
  for (let i = 0; i < 12; i++)
    for (let t = 0; t <= due[i]; t++)
      if (slots[t] > 0) {
        slots[t]--;
        fifo.push([i, t]);
        break;
      }
  const assignment = result?.assignment ?? [],
    weighted = (rows) => rows.reduce((s, [i]) => s + priority[i], 0),
    unserved = due.map((_, i) => i).filter((i) => !assignment.some(([a]) => a === i));
  return {
    summary: result
      ? 'FEASIBLE · exact priority assignment'
      : 'INFEASIBLE · mandatory orders cannot fit',
    metrics: [
      metric('Orders scheduled', assignment.length + '/12'),
      metric('Optimized weighted service', weighted(assignment)),
      metric('FIFO weighted service', weighted(fifo)),
    ],
    events: [
      event('Capacity split', cap.join(' / ') + ' slots per wave', 'info'),
      event(
        'Exact optimizer',
        result
          ? 'Feasible optimum across allowed assignments.'
          : 'No feasible all-order assignment.',
        result ? 'pass' : 'block',
      ),
      event(
        'Unserved orders',
        unserved.join(', ') || 'None',
        unserved.length ? 'warn' : 'pass',
      ),
    ],
    details: {
      capacity,
      strict,
      cap,
      orders: due.map((d, i) => ({ id: i, dueWave: d, priority: priority[i] })),
      assignment,
      fifo,
      unserved,
      feasible: Boolean(result),
      weighted: weighted(assignment),
      fifoWeighted: weighted(fifo),
      states: memo.size,
    },
  };
}

const LANG = {
  es: {
    within: 'en un plazo de',
    after: 'después de',
    business: 'días hábiles',
    term: 'crédito de servicio',
  },
  ja: { within: '以内', after: '経過後', business: '営業日', term: 'サービスクレジット' },
  hi: { within: 'के भीतर', after: 'के बाद', business: 'कार्य दिवस', term: 'सेवा क्रेडिट' },
};
const norm = (s) => s.normalize('NFKC').toLowerCase();
const digit = (c) => {
  for (const base of [48, 0x660, 0x6f0, 0x966, 0x9e6, 0xff10]) {
    let i = c.codePointAt(0) - base;
    if (i >= 0 && i <= 9) return String(i);
  }
  return c;
};
export function lingua({ locale = 'es', mutation = 'temporal', custom = '' } = {}) {
  const d = LANG[locale] ?? LANG.es,
    good = d.within + ' 5 ' + d.business + ' 100 AUD ' + d.term;
  const fixtures = {
    correct: good,
    temporal: good.replace(d.within, d.after),
    currency: good.replace('AUD', 'USD'),
    numeric: good.replace('100', '1000'),
    unknown: good.replace(d.within, '?'),
  };
  const input = String(custom || fixtures[mutation] || good).slice(0, 1000),
    s = norm(input).replace(/\p{Decimal_Number}/gu, digit),
    observed = (s.match(/\d+/g) || []).map(Number),
    findings = [];
  if (observed.join() !== '5,100') findings.push('NUMBER mismatch');
  if (/[-+−]\s*\d|\d[.,]\d/.test(s)) findings.push('REVIEW signed or fractional quantity');
  if (s.includes(norm(d.after))) findings.push('REVERSED temporal scope');
  if (!s.includes(norm(d.within))) findings.push('REVIEW unknown temporal scope');
  if (!s.includes(norm(d.business))) findings.push('UNIT mismatch');
  if (!s.includes('aud') || ['usd', 'eur', 'jpy', 'inr'].some((c) => s.includes(c)))
    findings.push('CURRENCY mismatch');
  if (!s.includes(norm(d.term))) findings.push('TERM mismatch');
  if (/\p{Cf}/u.test(input)) findings.push('REVIEW invisible control');
  const status = findings.some((f) => !f.startsWith('REVIEW'))
    ? 'FAIL'
    : findings.length
      ? 'REVIEW'
      : 'PASS_INVARIANTS';
  return {
    summary: status + ' · structured policy checks',
    metrics: [
      metric('Expected numbers', '5, 100'),
      metric('Observed numbers', observed.join(', ') || 'None'),
      metric('Findings', findings.length),
    ],
    events: findings.length
      ? findings.map((f) =>
          event('Invariant check', f, f.startsWith('REVIEW') ? 'warn' : 'block'),
        )
      : [
          event(
            'Invariant checks',
            'Numeric, temporal, unit, currency and term rules satisfied.',
            'pass',
          ),
        ],
    details: {
      locale,
      input,
      expected: [5, 100],
      observed,
      findings,
      status,
      limit: 'Not a semantic validator; other meaning changes may pass.',
    },
  };
}

export const apps = [
  app(
    'lineage-guard',
    'Lineage Guard',
    'Validate and quarantine a changing source batch, then recover dependent data behind an independent approval.',
    'In-memory transitions only; no database, real datasets, or durable audit.',
    [
      select(
        'fault',
        'Source mutation',
        ['currency', 'missing field', 'duplicate ID', 'amount range', 'none'],
        'currency',
      ),
      checkbox('repair', 'Stage a valid repair', true),
      select('reviewer', 'Repair reviewer', ['independent', 'same operator'], 'independent'),
    ],
    lineage,
  ),
  app(
    'meridian',
    'Meridian',
    'Calculate entity linkage evidence, apply tenant and identifier hard gates, and simulate reversible merge.',
    'Illustrative logistic score with explicit weights, not the Python calibrated model or customer data.',
    [
      { name: 'recordA', label: 'Record A name', type: 'text', default: 'Atlas Logistics' },
      { name: 'recordB', label: 'Record B name', type: 'text', default: 'Atlas Logistic' },
      select('stable', 'Stable identifier', ['match', 'missing', 'conflict'], 'match'),
      checkbox('postcode', 'Postcode matches', true),
      select('tenant', 'Tenant scope', ['same', 'different'], 'same'),
      number('threshold', 'Merge threshold', 0.85, 0.5, 0.99, 0.01),
      checkbox('reviewer', 'Independent reviewer present', true),
    ],
    meridian,
  ),
  app(
    'surface-signal',
    'Surface Signal',
    'Generate a synthetic image coupon, compute numerical texture features ' +
      'and detect acquisition shift before disposition.',
    'No real camera or industrial model; browser features and illustrative gate are not the Python fitted classifier.',
    [
      select('condition', 'Acquisition condition', ['nominal', 'blur', 'glare'], 'blur'),
      number('seed', 'Coupon seed', 501, 1, 10000),
      checkbox('defect', 'Inject a synthetic defect', true),
      checkbox('guard', 'Enable acquisition gate', true),
    ],
    surface,
  ),
  app(
    'harbor',
    'Harbor',
    'Exactly optimize 12 synthetic orders across two capacity-limited waves, comparing weighted service against FIFO.',
    'Equivalent fixed example solved with dynamic programming instead of SciPy MILP; no fulfillment action.',
    [
      number('capacity', 'Total order capacity', 8, 0, 15),
      checkbox('strict', 'All orders mandatory', false),
    ],
    harbor,
  ),
  app(
    'linguatrace',
    'LinguaTrace',
    'Check a synthetic multilingual policy for numeric, temporal, unit, currency and term invariants.',
    'Structured checks only, not full translation or semantic/legal validation.',
    [
      select('locale', 'Locale', ['es', 'ja', 'hi'], 'es'),
      select(
        'mutation',
        'Injected mutation',
        ['correct', 'temporal', 'currency', 'numeric', 'unknown'],
        'temporal',
      ),
      { name: 'custom', label: 'Optional custom policy text', type: 'text', default: '' },
    ],
    lingua,
  ),
];
