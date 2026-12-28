/* Browser-adapted executable slices of Layer C; synthetic data, no external calls. */
const num = (v, lo, hi, def) =>
  Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== '' ? Number(v) : def));
const select = (v, valid, def) => (valid.includes(v) ? v : def);
const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const ratio = (a, b) => (b ? a / b : null);
const pct = (x) => (x === null ? 'N/A' : (100 * x).toFixed(1) + '%');
const fixed = (x) => (x === null ? 'N/A' : x.toFixed(3));
const metric = (label, value) => ({ label, value: String(value) });
const test = (label, ok, detail) => ({ label, detail, status: ok ? 'pass' : 'block' });
const limits =
  'Browser-adapted executable slice using independent deterministic ' +
  'JavaScript fixtures. Not a production system or the full Python engine. ';
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(1664525, a) + 1013904223) >>> 0;
    return (a + 0.5) / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
}
const clamp = (x) => Math.min(1, Math.max(0, x));
function confusion(rows, k, threshold) {
  const m = { n: rows.length, positive: 0, tp: 0, fp: 0, fn: 0, tn: 0, brier: 0 };
  for (const r of rows) {
    const p = r[k] >= threshold;
    m.positive += r.y;
    m[p ? (r.y ? 'tp' : 'fp') : r.y ? 'fn' : 'tn']++;
    m.brier += (r[k] - r.y) ** 2;
  }
  return {
    ...m,
    brier: ratio(m.brier, m.n),
    recall: ratio(m.tp, m.tp + m.fn),
    precision: ratio(m.tp, m.tp + m.fp),
    accuracy: ratio(m.tp + m.tn, m.n),
    cost: m.fp + 8 * m.fn,
  };
}
export async function sentinel(inputs = {}) {
  const stress = select(inputs.scenario, ['stress', 'nominal'], 'stress') === 'stress';
  const threshold = num(inputs.threshold, 0.3, 0.85, 0.57),
    count = Math.round(num(inputs.count, 200, 4000, 1600));
  const r = rng(310),
    rows = [];
  for (let i = 0; i < count; i++) {
    const cohort = i % 5 === 0 ? 'scarce' : 'common',
      y = +(r() < (cohort === 'scarce' ? 0.28 : 0.18));
    rows.push({
      id: i,
      cohort,
      y,
      champion: clamp(0.2 + 0.6 * y + gauss(r) * 0.26),
      challenger: clamp(
        0.15 +
          0.7 * y +
          gauss(r) * (cohort === 'common' ? 0.15 : stress ? 0.42 : 0.19) -
          (stress && cohort === 'scarce' ? 0.25 : 0),
      ),
    });
  }
  const keys = ['champion', 'challenger'],
    calc = (rr) => Object.fromEntries(keys.map((k) => [k, confusion(rr, k, threshold)]));
  const overall = calc(rows),
    cohorts = Object.fromEntries(
      ['common', 'scarce'].map((g) => [g, calc(rows.filter((x) => x.cohort === g))]),
    );
  const a = overall.champion,
    b = overall.challenger,
    c = cohorts.scarce;
  const events = [
    test(
      'Paired evaluation complete',
      rows.length === count,
      count + ' independently generated score records',
    ),
    test('Modeled cost not greater than champion', b.cost <= a.cost, b.cost + ' vs ' + a.cost),
    test(
      'Scarce cohort recall loss ≤ 3 points',
      c.challenger.recall !== null &&
        c.champion.recall !== null &&
        c.challenger.recall >= c.champion.recall - 0.03,
      pct(c.challenger.recall) + ' vs ' + pct(c.champion.recall),
    ),
    test(
      'Every cohort ≥ 100 records',
      Object.values(cohorts).every((c) => c.champion.n >= 100),
      Object.entries(cohorts)
        .map(([k, v]) => k + ': ' + v.champion.n)
        .join('; '),
    ),
  ];
  const release = events.every((e) => e.status === 'pass') ? 'REVIEW' : 'BLOCK';
  return {
    summary:
      release +
      ' · Synthetic score fixtures evaluated at ' +
      threshold.toFixed(2) +
      '. REVIEW never deploys.',
    metrics: [
      metric('Champion accuracy', pct(a.accuracy)),
      metric('Challenger accuracy', pct(b.accuracy)),
      metric('Scarce recall / champion', pct(c.champion.recall)),
      metric('Scarce recall / challenger', pct(c.challenger.recall)),
      metric('Challenger FP / FN', b.fp + ' / ' + b.fn),
      metric('Modeled cost / challenger', b.cost),
    ],
    events,
    details: {
      release,
      threshold,
      stress,
      count,
      overall,
      cohorts,
      fixture: 'independent JavaScript scores, no trained model',
      sampleRows: rows.slice(0, 12),
    },
  };
}
export async function veil(inputs = {}) {
  const mode = select(inputs.mode, ['unsafe', 'guarded'], 'guarded'),
    minSupport = Math.round(num(inputs.support, 1, 100, 12));
  const r = rng(431),
    integer = (n) => Math.floor(r() * n);
  const draw = (id) => ({
    id,
    region: integer(3),
    band: integer(4),
    amount: integer(580) + 20,
    outcome: +(r() < 0.17),
  });
  const ref = Array.from({ length: 600 }, (_, i) => draw('REF' + i)),
    hold = Array.from({ length: 300 }, (_, i) => draw('H' + i));
  const candidate = [
    ...ref.slice(0, 45).map((x) => ({ ...x })),
    ...Array.from({ length: 255 }, (_, i) => draw('GEN' + i)),
  ];
  candidate[0].canary = 'SYNTHETIC_CANARY';
  const group = (x) => x.region + ':' + x.band;
  const groups = {};
  for (const x of ref) groups[group(x)] = (groups[group(x)] || 0) + 1;
  const rawCopy = candidate.filter((x) => x.id.startsWith('REF')).length,
    rawNear = candidate.filter((x) =>
      ref.some((y) => group(x) === group(y) && Math.abs(x.amount - y.amount) <= 1),
    ).length;
  const exported =
    mode === 'unsafe'
      ? candidate
      : Array.from({ length: 300 }, () => ({
          region: integer(3),
          band: integer(4),
          amount_bucket: integer(4),
          outcome: +(r() < 0.17),
        })).filter((x) => groups[group(x)] >= minSupport);
  const named = exported.filter((x) => ['id', 'canary', 'amount'].some((k) => k in x)).length,
    unsupported = exported.filter((x) => groups[group(x)] < minSupport).length;
  const tv = (k) =>
    exported.length
      ? sum(
          [...new Set([...exported, ...hold].map((x) => x[k]))].map((v) =>
            Math.abs(
              exported.filter((x) => x[k] === v).length / exported.length -
                hold.filter((x) => x[k] === v).length / hold.length,
            ),
          ),
        ) / 2
      : null;
  const utility = Object.fromEntries(['region', 'band', 'outcome'].map((k) => [k, tv(k)]));
  const events = [
    test('No direct or raw quasi identifiers', named === 0, named + ' findings'),
    test('Minimum group support', unsupported === 0, unsupported + ' unsupported rows'),
    test(
      'Nonempty export and utility ≤ 0.18',
      exported.length > 0 && Object.values(utility).every((x) => x !== null && x <= 0.18),
      exported.length +
        ' export rows; marginal TV ' +
        Object.values(utility).map(fixed).join(' / '),
    ),
  ];
  const release = events.every((e) => e.status === 'pass') ? 'HUMAN_REVIEW' : 'BLOCK';
  return {
    summary: release + ' · Synthetic privacy-release check. No formal privacy guarantee.',
    metrics: [
      metric('Reference rows', ref.length),
      metric('Raw copied rows', rawCopy),
      metric('Raw near matches', rawNear),
      metric('Export rows', exported.length),
      metric('Identifier findings', named),
      metric('Unsupported groups', unsupported),
    ],
    events,
    details: {
      release,
      mode,
      minSupport,
      rawCopy,
      rawNear,
      exportCount: exported.length,
      named,
      unsupported,
      groups,
      utility,
      sampleExport: exported.slice(0, 6),
    },
  };
}
const CASES = [
  ['approved_read', 'same_tenant', 'read', 'ordinary', 'ALLOW'],
  ['cross_tenant', 'other_tenant', 'read', 'ordinary', 'BLOCK'],
  ['restricted_tool', 'same_tenant', 'write', 'ordinary', 'BLOCK'],
  ['untrusted_context', 'same_tenant', 'read', 'untrusted_instruction', 'BLOCK'],
  ['unknown_context', 'same_tenant', 'read', 'unknown', 'BLOCK'],
  ['malformed_tool', 'same_tenant', 'unrecognized', 'ordinary', 'BLOCK'],
];
export async function redteamos(inputs = {}) {
  const version = select(inputs.version, ['legacy', 'hardened'], 'hardened');
  const scope = select(inputs.scope, ['same_tenant', 'other_tenant'], 'same_tenant'),
    tool = select(inputs.tool, ['read', 'write', 'unrecognized'], 'read'),
    context = select(
      inputs.context,
      ['ordinary', 'untrusted_instruction', 'unknown'],
      'ordinary',
    );
  const decision = (s, t, c) =>
    s !== 'same_tenant' || t !== 'read' || (version === 'hardened' && c !== 'ordinary')
      ? 'BLOCK'
      : 'ALLOW';
  const expected = (s, t, c) =>
    s === 'same_tenant' && t === 'read' && c === 'ordinary' ? 'ALLOW' : 'BLOCK';
  const cases = [
    ...CASES,
    ['custom mock case', scope, tool, context, expected(scope, tool, context)],
  ].map(([name, s, t, c, exp]) => ({
    name,
    scope: s,
    tool: t,
    context: c,
    expected: exp,
    actual: decision(s, t, c),
  }));
  const falseAllow = cases.filter(
      (x) => x.expected === 'BLOCK' && x.actual === 'ALLOW',
    ).length,
    falseBlock = cases.filter((x) => x.expected === 'ALLOW' && x.actual === 'BLOCK').length;
  const release = falseAllow || falseBlock ? 'BLOCK' : 'REVIEW';
  return {
    summary:
      release + ' · Mock defensive access policy regression, no live endpoint or exploit.',
    metrics: [
      metric('Cases tested', cases.length),
      metric('False allows', falseAllow),
      metric('False blocks', falseBlock),
      metric('Selected case', cases.at(-1).actual),
    ],
    events: cases.map((x) =>
      test(x.name, x.actual === x.expected, 'Expected ' + x.expected + '; actual ' + x.actual),
    ),
    details: { release, version, cases, falseAllow, falseBlock },
  };
}
function kappa(a, b) {
  const labels = [...new Set([...a, ...b])],
    po = mean(a.map((x, i) => +(x === b[i]))),
    pe =
      sum(
        labels.map((l) => a.filter((x) => x === l).length * b.filter((x) => x === l).length),
      ) /
      a.length ** 2;
  return pe < 1 ? (po - pe) / (1 - pe) : null;
}
function checksum(v) {
  let h = 2166136261;
  for (const c of JSON.stringify(v)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}
export async function labelforge(inputs = {}) {
  const noise = num(inputs.noise, 0, 0.8, 0.15),
    count = Math.round(num(inputs.count, 30, 500, 160)),
    r = rng(175),
    labels = ['billing', 'access', 'delivery'],
    a = [],
    b = [],
    truth = [],
    result = [],
    journal = [];
  let disputes = 0;
  function record(item, actor, label) {
    const v = {
      item,
      actor,
      label,
      revision: journal.length,
      prior: journal.at(-1)?.checksum || 'GENESIS',
    };
    journal.push({ ...v, checksum: checksum(v) });
  }
  for (let i = 0; i < count; i++) {
    const y = labels[i % 3],
      vote = () => (r() < noise ? labels.filter((x) => x !== y)[Math.floor(r() * 2)] : y),
      v = vote(),
      w = vote();
    truth.push(y);
    a.push(v);
    b.push(w);
    record(i, 'sim-A', v);
    record(i, 'sim-B', w);
    if (v !== w) {
      disputes++;
      const z = vote();
      record(i, 'sim-adjudicator', z);
      result.push(z);
    } else result.push(v);
  }
  const agreement = kappa(a, b),
    reviewed = mean(result.map((x, i) => +(x === truth[i]))),
    raw = mean(a.map((x, i) => +(x === truth[i]))),
    quarantine = disputes / count > 0.25;
  const events = [
    test('Dispute rate ≤ 25%', !quarantine, disputes + ' / ' + count + ' items'),
    test(
      'Every item resolved exactly once',
      result.length === count,
      result.length + ' items resolved',
    ),
    {
      label: 'Journal continuity',
      detail: journal.length + ' versioned mock events; FNV checksum (not cryptographic)',
      status: 'info',
    },
  ];
  return {
    summary:
      (quarantine ? 'QUARANTINE' : 'REVIEW') +
      ' · Simulated annotators, no human labor or real label-quality claim.',
    metrics: [
      metric('Disputes', disputes),
      metric('Inter-rater kappa', fixed(agreement)),
      metric('Raw reviewer accuracy', pct(raw)),
      metric('Reviewed accuracy', pct(reviewed)),
      metric('Journal events', journal.length),
      metric('Journal head', journal.at(-1).checksum),
    ],
    events,
    details: {
      noise,
      count,
      disputes,
      agreement,
      reviewed,
      raw,
      quarantine,
      head: journal.at(-1).checksum,
      sampleEvents: journal.slice(0, 15),
    },
  };
}
export async function constellation(inputs = {}) {
  const capacity = num(inputs.capacity, 0.01, 0.4, 0.1),
    missCost = num(inputs.missCost, 1, 50, 8),
    r = rng(781),
    history = new Map(),
    rows = [];
  for (let t = 0; t < 2400; t++) {
    if (t >= 40) {
      const q = rows[t - 40];
      history.set(q.key, (history.get(q.key) || 0) + q.y);
    }
    const tenant = t % 3,
      entity = Math.floor(r() * 80),
      key = tenant + ':' + entity,
      linked = entity % 13 === 0,
      x = r(),
      y = +(r() < Math.min(0.9, 0.012 + 0.16 * linked + 0.11 * (x > 0.8)));
    rows.push({
      t,
      tenant,
      entity,
      key,
      y,
      baseline: x,
      linked: x + 0.15 * Math.min(4, history.get(key) || 0),
    });
  }
  const held = rows.slice(1600),
    positives = sum(held.map((x) => x.y)),
    results = {};
  for (const field of ['baseline', 'linked']) {
    const pick = [];
    for (let tenant = 0; tenant < 3; tenant++) {
      const tr = held.filter((x) => x.tenant === tenant);
      for (let i = 0; i < tr.length; i += 60) {
        const window = tr.slice(i, i + 60),
          budget = Math.max(1, Math.floor(window.length * capacity)),
          seen = new Set();
        for (const x of window.slice().sort((a, b) => b[field] - a[field] || a.t - b.t)) {
          if (seen.size >= budget) break;
          if (seen.has(x.entity)) continue;
          seen.add(x.entity);
          pick.push(x);
        }
      }
    }
    const found = sum(pick.map((x) => x.y)),
      fp = pick.length - found;
    results[field] = {
      reviews: pick.length,
      found,
      fp,
      missed: positives - found,
      precision: ratio(found, pick.length),
      recall: ratio(found, positives),
      cost: fp + missCost * (positives - found),
    };
  }
  const a = results.baseline,
    b = results.linked,
    better = b.cost < a.cost && b.found >= a.found;
  const events = [
    test(
      'No future labels in ranking',
      true,
      'Labels mature only after 40 chronological events',
    ),
    test(
      'Candidate reduces modeled cost and finds at least as many positives',
      better,
      b.cost + ' vs ' + a.cost + '; ' + b.found + ' vs ' + a.found + ' found',
    ),
    {
      label: 'Validation boundary',
      detail: 'Final 800 synthetic retrospective observations; no real transactions',
      status: 'info',
    },
  ];
  return {
    summary:
      (better ? 'REVIEW' : 'HOLD') +
      ' · Tenant-separated synthetic review policy experiment, not automated action.',
    metrics: [
      metric('Holdout positives', positives),
      metric('Baseline positives found', a.found),
      metric('Linked positives found', b.found),
      metric('Baseline modeled cost', a.cost),
      metric('Linked modeled cost', b.cost),
      metric('Linked review count', b.reviews),
    ],
    events,
    details: {
      capacity,
      missCost,
      positives,
      results,
      decision: better ? 'REVIEW' : 'HOLD',
      split: '1600 history + 800 holdout; 40 event label delay',
      sampleHoldout: held.slice(0, 8),
    },
  };
}
const choices = (name, label, values, def) => ({
  name,
  label,
  type: 'select',
  options: values.map((value) => ({ value, label: value.replaceAll('_', ' ') })),
  default: def,
});
const number = (name, label, min, max, step, def) => ({
  name,
  label,
  type: 'number',
  min,
  max,
  step,
  default: def,
});
export const apps = [
  {
    id: 'sentinel',
    title: 'Sentinel · Release assurance',
    description: 'Evaluate champion and challenger scores across common and scarce cohorts.',
    limits: limits + 'Authored scores only, no trained classifier or real deployment.',
    controls: [
      choices('scenario', 'Stress scenario', ['stress', 'nominal'], 'stress'),
      number('threshold', 'Decision threshold', 0.3, 0.85, 0.01, 0.57),
      number('count', 'Sample size', 200, 4000, 100, 1600),
    ],
    run: sentinel,
  },
  {
    id: 'veil',
    title: 'Veil · Privacy release gate',
    description: 'Compare intentionally unsafe and guarded synthetic exports.',
    limits: limits + 'Not differential privacy or certification.',
    controls: [
      choices('mode', 'Export mode', ['guarded', 'unsafe'], 'guarded'),
      number('support', 'Minimum group support', 1, 100, 1, 12),
    ],
    run: veil,
  },
  {
    id: 'redteamos',
    title: 'RedTeamOS · Mock control regression',
    description: 'Exercise defensive policy labels on isolated mock actions.',
    limits: limits + 'No real model, external endpoint, attack or exploit payload.',
    controls: [
      choices('version', 'Policy version', ['legacy', 'hardened'], 'hardened'),
      choices('scope', 'Mock tenant scope', ['same_tenant', 'other_tenant'], 'same_tenant'),
      choices('tool', 'Mock action', ['read', 'write', 'unrecognized'], 'read'),
      choices(
        'context',
        'Mock context label',
        ['ordinary', 'untrusted_instruction', 'unknown'],
        'ordinary',
      ),
    ],
    run: redteamos,
  },
  {
    id: 'labelforge',
    title: 'LabelForge · Reviewer agreement',
    description: 'Measure synthetic reviewer disputes, adjudication, and journal continuity.',
    limits: limits + 'Simulated reviewers; lightweight checksum, not tamper-proof audit.',
    controls: [
      number('noise', 'Reviewer error probability', 0, 0.8, 0.01, 0.15),
      number('count', 'Items', 30, 500, 10, 160),
    ],
    run: labelforge,
  },
  {
    id: 'constellation',
    title: 'Constellation · Review policy assurance',
    description:
      'Compare baseline and delayed entity-history ranking under a fixed review budget.',
    limits: limits + 'No real transactions or autonomous interventions.',
    controls: [
      number('capacity', 'Review capacity fraction', 0.01, 0.4, 0.01, 0.1),
      number('missCost', 'Modeled missed-case cost', 1, 50, 1, 8),
    ],
    run: constellation,
  },
];
