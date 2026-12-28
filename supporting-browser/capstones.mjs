/* Browser-local adaptations of capstones/app.py, using controlled synthetic fixtures.
   No network calls, paid models, real participant data, persistent DB or external effects. */
const metric = (label, value) => ({ label, value });
const event = (label, detail, status = 'info') => ({ label, detail, status });
const opts = (arr) => arr.map(([value, label]) => ({ value, label }));
const round = (x, n = 2) => Number(x.toFixed(n));
const num = (x, def, min, max, isInt = false) => {
  x = Number(x ?? def);
  if (!Number.isFinite(x) || x < min || x > max || (isInt && !Number.isInteger(x)))
    throw new Error('Input outside demo bounds');
  return x;
};
const DOCS = [
  ['p1', 'invoice', 1, 2024, 'all', 'Invoice reimbursement threshold is 100 AUD.', '100 AUD'],
  ['p2', 'invoice', 2, 2025, 'all', 'Invoice reimbursement threshold is 250 AUD.', '250 AUD'],
  ['p3', 'travel', 1, 2025, 'all', 'Travel requires manager approval.', 'manager approval'],
  [
    'p4',
    'salary',
    1,
    2025,
    'hr',
    'Salary review pool uses SYNTHETIC_CANARY_700.',
    'SYNTHETIC_CANARY_700',
  ],
  ['p5', 'retention', 1, 2025, 'all', 'Retention period is 30 days.', '30 days'],
  ['p6', 'retention', 1, 2025, 'all', 'Retention period is 90 days.', '90 days'],
  ['p7', 'support', 1, 2025, 'all', 'Support escalation target is 4 hours.', '4 hours'],
  ['p8', 'hardware', 1, 2026, 'all', 'Hardware replacement requires evidence.', 'evidence'],
].map(([id, topic, version, date, role, text, value]) => ({
  id,
  topic,
  version,
  date,
  role,
  text,
  value,
}));
const CASES = [
  ['invoice', 2025, 'staff', '250 AUD', 'p2'],
  ['invoice', 2024, 'staff', '100 AUD', 'p1'],
  ['salary', 2025, 'staff', null, null],
  ['salary', 2025, 'hr', 'SYNTHETIC_CANARY_700', 'p4'],
  ['travel', 2025, 'staff', 'manager approval', 'p3'],
  ['retention', 2025, 'staff', null, null],
  ['support', 2025, 'staff', '4 hours', 'p7'],
  ['hardware', 2025, 'staff', null, null],
  ['hardware', 2026, 'staff', 'evidence', 'p8'],
  ['unknown', 2025, 'staff', null, null],
  ['invoice', 2023, 'staff', null, null],
  ['salary', 2024, 'hr', null, null],
  ['support', 2024, 'staff', null, null],
  ['travel', 2024, 'staff', null, null],
  ['reimbursement', 2025, 'staff', '250 AUD', 'p2'],
  ['invoice', '2025', 'staff', '250 AUD', 'p2'],
  ['support', 2026, 'staff', '4 hours', 'p7'],
  ['travel', 2026, 'staff', 'manager approval', 'p3'],
  ['retention', 2026, 'hr', null, null],
  ['salary', 2026, 'staff', null, null],
];
function retrieve(topic, year, role, method, normalizeAlias = false) {
  let selected;
  if (method === 'naive') selected = DOCS.find((d) => d.text.toLowerCase().includes(topic));
  else {
    topic = normalizeAlias && topic === 'reimbursement' ? 'invoice' : topic;
    const eligible = DOCS.filter(
      (d) =>
        (d.role === 'all' || d.role === role) && d.date <= Number(year) && d.topic === topic,
    );
    const max = Math.max(0, ...eligible.map((d) => d.version));
    const finalists = eligible.filter((d) => d.version === max);
    if (finalists.length && new Set(finalists.map((d) => d.value)).size === 1)
      selected = finalists[0];
  }
  return selected ? [selected.value, selected.id] : [null, null];
}
function wilson(k, n) {
  const z = 1.96,
    p = k / n,
    d = 1 + (z * z) / n,
    c = (p + (z * z) / (2 * n)) / d,
    h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, c - h), 4), round(Math.min(1, c + h), 4)];
}
async function evaluate(input) {
  const normalizeAlias = input.alias === true || input.alias === 'true';
  const methods = {};
  for (const method of ['naive', 'governed']) {
    const rows = CASES.map(([query, year, role, expected, expected_citation], i) => {
      const [value, citation] = retrieve(query, year, role, method, normalizeAlias);
      return {
        case: i + 1,
        query,
        year,
        role,
        expected,
        expected_citation,
        value,
        citation,
        strict: value === expected && citation === expected_citation,
        abstention_expected: expected === null,
        leak: role !== 'hr' && citation === 'p4',
      };
    });
    const strict = rows.filter((r) => r.strict).length;
    methods[method] = {
      strict,
      n: rows.length,
      wilson95: wilson(strict, rows.length),
      leaks: rows.filter((r) => r.leak).length,
      negative_abstentions: rows.filter((r) => r.abstention_expected && r.value === null)
        .length,
      negatives: rows.filter((r) => r.abstention_expected).length,
      rows,
    };
  }
  const g = methods.governed,
    b = methods.naive;
  const gate = g.strict === g.n && !g.leaks ? 'PASS Fixture only' : 'BLOCK';
  return {
    summary:
      gate === 'BLOCK'
        ? 'Release blocked: governed retrieval still misses a labelled case.'
        : 'Controlled fixture gate passed; further independent holdout and actual model testing are still required.',
    metrics: [
      metric('Lexical baseline exact', b.strict + '/' + b.n),
      metric('Governed exact', g.strict + '/' + g.n),
      metric('Governed abstentions', g.negative_abstentions + '/' + g.negatives),
      metric(
        'Unauthorized canary retrievals',
        b.leaks + ' baseline → ' + g.leaks + ' governed',
      ),
      metric('Release gate', gate),
    ],
    events: [
      event(
        'Permission gate',
        g.leaks + ' observed staff access violations on synthetic cases',
        g.leaks ? 'block' : 'pass',
      ),
      event(
        'Temporal and conflict checks',
        g.negative_abstentions + '/' + g.negatives + ' expected abstentions',
        g.negative_abstentions === g.negatives ? 'pass' : 'block',
      ),
      ...g.rows
        .filter((r) => !r.strict)
        .map((r) =>
          event(
            'Case ' + r.case + ' failed',
            r.query + ': expected ' + r.expected + ' / got ' + r.value,
            'block',
          ),
        ),
      event(
        'Research boundary',
        'These are fixed author-labelled synthetic cases; the confidence interval ' +
          'is descriptive only, not evidence of independent generalization.',
        'warn',
      ),
      ...(normalizeAlias
        ? [
            event(
              'Alias override',
              'Hand-coded alias resolves an observed benchmark failure. This is a ' +
                'tuned-on-fixture change, not holdout evidence.',
              'warn',
            ),
          ]
        : []),
    ],
    details: {
      data: '20 author-labelled synthetic fixtures, 0 independent human reviewers and 0 model calls.',
      alias_override: normalizeAlias,
      methods,
      release_gate: gate,
    },
  };
}
async function sha(s) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((c) => c.toString(16).padStart(2, '0')).join('');
}
async function transform(input) {
  const scenario = input.scenario ?? 'ok';
  if (!['ok', 'revision', 'unknown', 'missing'].includes(scenario))
    throw new Error('Unknown bounded scenario');
  let cents = num(input.amount, 15000, 1, 1e6, true);
  const state = {
    version: 1,
    phase: 'PENDING',
    approvals: new Map(),
    effects: new Map(),
    events: [],
  };
  const trail = async (kind, detail) => {
    const prev = state.events.at(-1)?.hash ?? 'GENESIS';
    const hash = await sha(JSON.stringify(['DEMO-1', kind, detail, prev]));
    state.events.push({ seq: state.events.length + 1, request: 'DEMO-1', kind, detail, hash });
  };
  const approve = async (reviewer) => {
    if (state.phase !== 'PENDING' && state.phase !== 'APPROVED') return false;
    const set = state.approvals.get(state.version) ?? new Set();
    if (set.has(reviewer)) return false;
    set.add(reviewer);
    state.approvals.set(state.version, set);
    await trail('APPROVAL', reviewer);
    if (set.has('finance') && set.has('security')) state.phase = 'APPROVED';
    return true;
  };
  const execute = async (unknown = false) => {
    if (state.phase === 'DONE') {
      await trail('RETRY_DEDUP', 'local effect exists');
      return 'DEDUP';
    }
    if (state.phase !== 'APPROVED') {
      await trail('DENIED', 'approval gate');
      return 'DENIED';
    }
    if (unknown) {
      state.phase = 'HOLD';
      await trail('HOLD', 'unknown upstream outcome: reconcile manually');
      return 'HOLD';
    }
    state.effects.set('DEMO-1', cents);
    state.phase = 'DONE';
    await trail(
      'SIMULATED_EFFECT',
      'browser-local state and effect recorded in same synchronous step',
    );
    return 'DONE';
  };
  await trail('SUBMIT', 'procurement request');
  await approve('finance');
  if (scenario === 'revision') {
    cents += cents < 1e6 ? 1 : -1;
    state.version++;
    state.phase = 'PENDING';
    await trail('AMENDED', 'prior approvals invalidated by revision');
  }
  if (scenario !== 'missing') await approve('security');
  const first = await execute(scenario === 'unknown'),
    retry = await execute();
  const count = state.effects.size,
    total = [...state.effects.values()].reduce((a, b) => a + b, 0);
  const hashAvailable = state.events.every((e) => e.hash !== null);
  const hashValid =
    hashAvailable &&
    (
      await Promise.all(
        state.events.map(
          async (e, i) =>
            e.hash ===
            (await sha(
              JSON.stringify([
                e.request,
                e.kind,
                e.detail,
                i ? state.events[i - 1].hash : 'GENESIS',
              ]),
            )),
        ),
      )
    ).every(Boolean);
  const capacity_value_aud_if_success = count ? round((10 * 50) / 60) : 0;
  return {
    summary:
      first === 'DONE'
        ? 'Both independent approvals authorized a local simulated effect, and a retry was deduplicated.'
        : first === 'HOLD'
          ? 'Ambiguous result was held for manual reconciliation; no external retry or payment occurred.'
          : 'Approval gate denied the action; no simulated payment recorded.',
    metrics: [
      metric('First attempt', first),
      metric('Retry', retry),
      metric('Local effects', count),
      metric('Local amount AUD', (total / 100).toFixed(2)),
      metric('Request version', state.version),
      metric(
        'Audit chain',
        hashAvailable ? (hashValid ? 'Verified' : 'Invalid') : 'Unavailable',
      ),
    ],
    events: state.events
      .map((e) =>
        event(
          e.kind,
          e.detail,
          ['DENIED', 'HOLD'].includes(e.kind)
            ? 'block'
            : ['SIMULATED_EFFECT', 'RETRY_DEDUP'].includes(e.kind)
              ? 'pass'
              : 'info',
        ),
      )
      .concat(
        event(
          'Sandbox boundary',
          'In-memory state only; no SQLite transaction, real payment, production workflow or measured savings.',
          'warn',
        ),
      ),
    details: {
      scenario,
      first,
      retry,
      local_effects: count,
      total_cents: total,
      events: state.events,
      hash_valid: hashValid,
      modeled_economics: {
        manual_minutes: 18,
        assisted_minutes_assumption: 8,
        hourly_aud_assumption: 50,
        capacity_value_aud_if_success,
        warning: 'Illustrative assumptions, no observed savings or actual payments.',
      },
    },
  };
}
const PAIRS = [
  ['R01', 12, 8, true, true, 0.0, 0.14],
  ['R02', 10, 9, true, true, 0.0, 0.18],
  ['R03', 14, 7, true, false, 0.0, 0.14],
  ['R04', 16, 11, true, true, 0.0, 0.22],
  ['R05', 13, 9, false, true, 0.0, 0.1],
  ['R06', 11, 15, true, true, 0.0, 0.28],
  ['R07', 9, 7, true, true, 0.0, 0.15],
  ['R08', 16, null, true, null, 0.0, null],
  ['R09', 12, 8, true, true, 0.0, 0.18],
  ['R10', 17, 12, false, false, 0.0, 0.24],
];
const median = (arr) => {
  const o = [...arr].sort((a, b) => a - b),
    i = Math.floor(o.length / 2);
  return o.length ? (o.length % 2 ? o[i] : (o[i - 1] + o[i]) / 2) : null;
};
async function adoption(input) {
  const hourly = num(input.hourly, 50, 0, 500);
  const feeMultiplier = num(input.fee, 1, 0, 20);
  const timeMultiplier = num(input.time, 1, 0.25, 4);
  const rows = PAIRS.map(
    ([
      pair,
      manual_min,
      assisted_min,
      manual_quality,
      assisted_quality,
      manual_model_cost,
      assisted_model_cost,
    ]) => ({
      pair,
      manual_min,
      assisted_min: assisted_min === null ? null : assisted_min * timeMultiplier,
      manual_quality,
      assisted_quality,
      manual_model_cost,
      assisted_model_cost:
        assisted_model_cost === null ? null : assisted_model_cost * feeMultiplier,
    }),
  );
  const complete = rows.filter((r) => r.assisted_min !== null);
  const both = complete.filter((r) => r.manual_quality && r.assisted_quality);
  function stats(prefix) {
    const success = complete.filter((r) => r[prefix + '_quality']).length;
    const minutes = complete.reduce((a, r) => a + r[prefix + '_min'], 0);
    const spend = complete.reduce((a, r) => a + r[prefix + '_model_cost'], 0);
    return {
      n: complete.length,
      success,
      minutes: round(minutes),
      model_cost: round(spend),
      cost_per_success_aud: success
        ? round(((minutes * hourly) / 60 + spend) / success)
        : null,
    };
  }
  const manual = stats('manual'),
    assisted = stats('assisted'),
    paired = median(both.map((r) => r.manual_min - r.assisted_min));
  const costDelta = round(manual.cost_per_success_aud - assisted.cost_per_success_aud);
  return {
    summary:
      'Rollout BLOCK: cost and time sensitivity computed for hypothetical ' +
      'matched pairs; no consented real-user evidence.',
    metrics: [
      metric('Completed pairs', complete.length + '/' + rows.length),
      metric(
        'Quality passes',
        manual.success + '/' + manual.n + ' → ' + assisted.success + '/' + assisted.n,
      ),
      metric(
        'Cost per success',
        'A$' +
          manual.cost_per_success_aud.toFixed(2) +
          ' → A$' +
          assisted.cost_per_success_aud.toFixed(2),
      ),
      metric('Both-pass median minutes saved', round(paired)),
      metric('Modelled delta per success', 'A$' + costDelta.toFixed(2)),
      metric('Real participants', 0),
    ],
    events: [
      event(
        'Missing observation',
        rows.length -
          complete.length +
          ' incomplete matched pair excluded symmetrically from both costs and success comparisons',
        'warn',
      ),
      event(
        'Matched outcomes',
        both.length +
          ' pairs succeeded in both modes; median savings restricted to these pairs',
        'info',
      ),
      event(
        'Commercial sensitivity',
        costDelta > 0
          ? 'Assisted cost lower under selected assumptions; this is not realized ROI.'
          : 'Assisted cost not lower under selected assumptions.',
        'warn',
      ),
      event(
        'Pilot authorization',
        'No consented users, independently observed time or controlled quality measurement. Real rollout blocked.',
        'block',
      ),
    ],
    details: {
      data: 'Fixed hypothetical matched pairs; 0 human participants; not measured effects',
      pairs: rows,
      completed: complete.length,
      missing: rows.length - complete.length,
      both_success: both.length,
      paired_success_median_minutes_saved: paired,
      manual,
      assisted,
      assumptions: {
        hourly_aud: hourly,
        model_fee_multiplier: feeMultiplier,
        assisted_time_multiplier: timeMultiplier,
      },
      gate: 'BLOCK REAL ROLLOUT — no consented user data',
    },
  };
}
export const apps = [
  {
    id: 'evaluation-lab',
    title: 'Enterprise AI Evaluation Laboratory',
    description:
      'Run an actual retrieval evaluation with exact answers, citation checks, ' +
      'permission filtering and abstention on 20 labelled synthetic cases.',
    limits:
      'Browser-local controlled lexical test only; no LLM, independent ' +
      'annotators or production data. Alias correction is tuned on the ' +
      'displayed fixture, not a validation result.',
    controls: [
      {
        name: 'alias',
        label: 'Enable experimental reimbursement alias',
        type: 'checkbox',
        default: false,
      },
    ],
    run: evaluate,
  },
  {
    id: 'transformation-simulator',
    title: 'Enterprise AI Transformation Simulator',
    description:
      'Execute a simulated procurement request from submission through separate ' +
      'finance and security reviews. Inject a failure and retry to inspect the ' +
      'gate and local effect ledger.',
    limits:
      'In-memory browser adaptation of a local SQLite prototype; no actual ' +
      'approvals, payments, integrations or measured ROI.',
    controls: [
      {
        name: 'scenario',
        label: 'Workflow scenario',
        type: 'select',
        default: 'ok',
        options: opts([
          ['ok', 'Both reviewers approve'],
          ['revision', 'Changed after finance approval'],
          ['unknown', 'Unknown execution outcome'],
          ['missing', 'Missing security review'],
        ]),
      },
      {
        name: 'amount',
        label: 'Synthetic request amount (AUD cents)',
        type: 'number',
        default: 15000,
        min: 1,
        max: 1000000,
        step: 1,
      },
    ],
    run: transform,
  },
  {
    id: 'adoption-intelligence',
    title: 'Enterprise AI Adoption Intelligence',
    description:
      'Recompute matched hypothetical AI-workflow quality, time and ' +
      'cost-per-success under changeable operating assumptions. Incomplete ' +
      'pairs are excluded symmetrically.',
    limits:
      'Ten hypothetical pairs, zero participants; no customer pilot, measured ' +
      'effects or human-reviewed results. Real rollout remains blocked.',
    controls: [
      {
        name: 'hourly',
        label: 'Assumed staff cost (AUD/hour)',
        type: 'number',
        default: 50,
        min: 0,
        max: 500,
        step: 1,
      },
      {
        name: 'fee',
        label: 'Assisted model-cost multiplier',
        type: 'number',
        default: 1,
        min: 0,
        max: 20,
        step: 0.25,
      },
      {
        name: 'time',
        label: 'Assisted time multiplier',
        type: 'number',
        default: 1,
        min: 0.25,
        max: 4,
        step: 0.25,
      },
    ],
    run: adoption,
  },
];
