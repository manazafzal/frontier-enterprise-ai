import F from './layer-d-fixtures.mjs';
const num = (x, d, min, max) => {
  const n = x === undefined ? d : Number(x);
  if (!Number.isFinite(n) || n < min || n > max) throw Error('Input outside supported bounds');
  return n;
};
const int = (x, d, min, max) => {
  const n = num(x, d, min, max);
  if (!Number.isInteger(n)) throw Error('Integer required');
  return n;
};
const sel = (v, d, opts) => {
  v = v ?? d;
  if (!opts.includes(v)) throw Error('Unknown option');
  return v;
};
const metric = (label, value) => ({ label, value });
const event = (label, detail, status = 'info') => ({ label, detail, status });
const select = (name, label, defaultValue, options) => ({
  name,
  label,
  type: 'select',
  default: defaultValue,
  options: options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)),
});
const number = (name, label, defaultValue, min, max, step = 1) => ({
  name,
  label,
  type: 'number',
  default: defaultValue,
  min,
  max,
  step,
});
const check = (name, label, defaultValue = false) => ({
  name,
  label,
  type: 'checkbox',
  default: defaultValue,
});
const pct = (x) => (100 * x).toFixed(2) + '%';
const fixed = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : 'N/A');
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
const median = (xs) => {
  let a = [...xs].sort((a, b) => a - b),
    n = a.length;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
};
const percentile = (xs, p) =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * p) - 1] : null;
const mapCounts = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));
const tick = (x) => Math.ceil(x / 50) * 50;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function meter(i = {}) {
  const attempts = int(i.attempts, 32, 1, 1000),
    u = int(i.units, 150, 0, 1e6),
    correct = int(i.corrected, 130, 0, 1e6),
    statement = int(i.statement, 130, 0, 1e6),
    conflict = !!i.conflict;
  const ledger = new Map(),
    events = [];
  let duplicates = 0,
    conflicts = 0;
  for (let j = 0; j < attempts; j++) {
    let payload = {
      units: u + (conflict && j === attempts - 1 && j > 0 ? 1 : 0),
      type: 'usage',
    };
    if (!ledger.has('usage-1')) ledger.set('usage-1', payload);
    else if (eq(ledger.get('usage-1'), payload)) duplicates++;
    else conflicts++;
  }
  const accepted = ledger.get('usage-1').units;
  ledger.set('credit-1', { units: correct - accepted, type: 'correction', ref: 'usage-1' });
  const total = sum([...ledger.values()], (r) => r.units),
    over = Math.max(0, total - 100),
    invoice = 2000000 + 12000 * over;
  events.push(
    event(
      'Idempotent ingestion',
      `One usage event, ${duplicates} exact duplicate(s), ${conflicts} conflicting replay(s) blocked`,
      conflicts ? 'warn' : 'pass',
    ),
  );
  events.push(
    event(
      'Immutable adjustment',
      `Original ${accepted} + adjustment ${correct - accepted} = ${total}`,
      'pass',
    ),
  );
  events.push(
    event(
      'Statement reconciliation',
      `Provider reports ${statement}; internal ledger reports ${total}`,
      statement === total ? 'pass' : 'block',
    ),
  );
  return {
    summary: 'Local ledger replay with new usage, correction and statement inputs.',
    metrics: [
      metric('Accepted usage', 1),
      metric('Duplicates', duplicates),
      metric('Conflicts rejected', conflicts),
      metric('Corrected units', total),
      metric('Modeled invoice (USD)', '$' + fixed(invoice / 1e6)),
      metric('Reconciliation', statement === total ? 'MATCH' : 'REVIEW'),
    ],
    events,
    details: {
      attempts,
      duplicates,
      conflicts,
      ledger: [...ledger],
      invoiceMicroUsd: invoice,
      reconcileDelta: statement - total,
    },
  };
}
function infra(cap, policy, n, scenario) {
  const c = F.infraConfig,
    t = F.infraTrace.slice(0, n).map((x) => ({
      work: {
        ...x.work,
        arrival: tick(x.work.arrival * (scenario === 'burst' ? 0.62 : 1)),
        deadline:
          tick(x.work.arrival * (scenario === 'burst' ? 0.62 : 1)) +
          x.work.deadline -
          x.work.arrival,
      },
      jitter: x.jitter,
    }));
  const dev = Object.entries(c.devices).map(([id, spec]) => ({
      id,
      spec,
      task: null,
      previous: null,
    })),
    tn = Object.keys(c.tenants),
    counts = mapCounts(tn),
    allocation = mapCounts(tn),
    out = [],
    dispatch = [];
  let queue = [],
    j = 0,
    now = 0,
    energy = 0,
    peak = 0,
    violations = 0;
  const power = () => sum(dev, (d) => (d.task ? d.spec.active_w : d.spec.idle_w));
  const memory = (q) =>
    c.models[q.model].weights_gb +
    c.models[q.model].context_gb_per_token * (q.prompt + q.output);
  const cmp = (a, b) => {
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
    return 0;
  };
  while (j < t.length || queue.length || dev.some((d) => d.task)) {
    if (now > t.at(-1).work.deadline + 65000) throw Error('Simulation horizon exceeded');
    for (const d of dev)
      if (d.task && d.until <= now) {
        let q = d.task;
        counts[q.tenant]--;
        out.push({
          ...q,
          status: now <= q.deadline ? 'on_time' : 'late',
          end: now,
          start: d.start,
        });
        d.previous = q.tenant;
        d.task = null;
      }
    while (j < t.length && t[j].work.arrival <= now) {
      queue.push(t[j]);
      j++;
    }
    queue = queue.filter((x) => {
      if (x.work.deadline <= now) {
        out.push({ ...x.work, status: 'expired' });
        return false;
      }
      return true;
    });
    while (queue.length) {
      let choices = [],
        p = power();
      for (const x of queue)
        for (const d of dev) {
          const q = x.work,
            s = d.spec,
            tenant = c.tenants[q.tenant];
          if (
            d.task ||
            !tenant.regions.includes(s.region) ||
            memory(q) > s.memory_gb ||
            counts[q.tenant] >= tenant.max_active ||
            p + s.active_w - s.idle_w > cap
          )
            continue;
          const setup = d.previous !== null && d.previous !== q.tenant ? 100 : 0,
            est = tick(
              (q.prompt / s.prefill_tok_s + q.output / s.decode_tok_s) * 1000 + setup,
            );
          if (policy === 'policy' && now + est * 1.1 > q.deadline) continue;
          const debt =
            (allocation[q.tenant] / tenant.weight -
              Math.min(...tn.map((k) => allocation[k] / c.tenants[k].weight))) /
            30;
          const rank = q.deadline - now - est + Math.min(350, debt) - 0.35 * (now - q.arrival);
          const score =
            policy === 'fixed'
              ? [q.arrival, q.id, -s.decode_tok_s, d.id]
              : [rank, q.arrival, q.id, ((s.active_w - s.idle_w) * est) / 1000, est, d.id];
          choices.push({ x, d, est, setup, score });
        }
      if (!choices.length) break;
      const { x, d, est, setup } = choices.sort((a, b) => cmp(a.score, b.score))[0],
        q = x.work;
      queue = queue.filter((k) => k !== x);
      counts[q.tenant]++;
      allocation[q.tenant] += q.prompt + q.output;
      d.start = now;
      d.task = q;
      d.until = now + tick(Math.max(50, (est - setup) * x.jitter[d.id] + setup));
      dispatch.push({
        id: q.id,
        tenant: q.tenant,
        device: d.id,
        powerW: power(),
        start: now,
        scrubMs: setup,
      });
    }
    if (!(j < t.length || queue.length || dev.some((d) => d.task))) break;
    const p = power();
    peak = Math.max(p, peak);
    violations += Number(p > cap);
    energy += (p * 50) / 3600000;
    now += 50;
  }
  const on = out.filter((x) => x.status === 'on_time'),
    rates = tn.map((tenant) => {
      const rows = out.filter((r) => r.tenant === tenant);
      return {
        tenant,
        requests: rows.length,
        onTime: rows.filter((r) => r.status === 'on_time').length,
        rate: rows.length
          ? rows.filter((r) => r.status === 'on_time').length / rows.length
          : null,
      };
    });
  const vals = rates.map((r) => r.rate).filter((v) => v !== null),
    tokens = sum(on, (r) => r.output);
  return {
    requests: n,
    onTime: on.length,
    late: out.filter((r) => r.status === 'late').length,
    expired: out.filter((r) => r.status === 'expired').length,
    peakW: peak,
    powerViolations: violations,
    energyWh: energy,
    whPer1k: tokens ? (energy * 1000) / tokens : null,
    gap: Math.max(...vals) - Math.min(...vals),
    rates,
    dispatch,
  };
}
async function inference(i = {}) {
  const cap = int(i.cap, 1350, 495, 3000),
    n = int(i.requests, 180, 1, 180),
    scenario = sel(i.scenario, 'normal', ['normal', 'burst']);
  const a = infra(cap, 'fixed', n, scenario),
    b = infra(cap, 'policy', n, scenario);
  return {
    summary:
      'Paired virtual-time scheduling of an identical frozen synthetic ' +
      'workload. Guarded policy may trade fairness for throughput.',
    metrics: [
      metric('Fixed on-time', a.onTime + '/' + n),
      metric('Policy on-time', b.onTime + '/' + n),
      metric('Policy peak watts', b.peakW),
      metric('Power violations', b.powerViolations),
      metric('Policy energy Wh', fixed(b.energyWh)),
      metric('Policy tenant SLO gap', pct(b.gap)),
    ],
    events: [
      event(
        'Power gate',
        `${b.powerViolations} sampled violation(s); peak ${b.peakW} W vs ${cap} W`,
        b.powerViolations ? 'block' : 'pass',
      ),
      event(
        'Completion comparison',
        `Policy ${b.onTime}; fixed ${a.onTime}; ${b.expired} policy queue expirations`,
        b.onTime >= a.onTime ? 'pass' : 'warn',
      ),
      event(
        'Fairness comparison',
        `Fixed gap ${pct(a.gap)}; policy gap ${pct(b.gap)}`,
        b.gap > a.gap ? 'warn' : 'pass',
      ),
    ],
    details: { fixed: a, policy: b, cap, scenario },
  };
}
function route(n, mode, storm, budgetFactor, cancel) {
  const c = F.routeConfig,
    providers = c.providers,
    tenants = c.tenants,
    spend = mapCounts(Object.keys(tenants)),
    breaker = Object.fromEntries(
      Object.keys(providers).map((k) => [k, { streak: 0, open: 0 }]),
    ),
    quality = {},
    latency = {},
    rows = [];
  for (let j = 0; j < n; j++) {
    const ev = F.routeTrace[j],
      q = ev.request,
      tenant = tenants[q.tenant],
      row = {
        id: q.id,
        tenant: q.tenant,
        status: 'blocked',
        attempts: [],
        cost: 0,
        elapsed: 0,
        quality: false,
        reason: 'no_eligible_route',
      };
    if (cancel && j % 97 === 0) {
      row.status = 'cancelled';
      row.reason = 'before_dispatch';
      rows.push(row);
      continue;
    }
    for (let attempt = 0; attempt < c.max_attempts; attempt++) {
      const denied = {},
        options = [];
      for (const [name, p] of Object.entries(providers)) {
        let reason = null;
        const key = q.tenant + '|' + name + '|' + q.task,
          ls = latency[name] || [],
          qs = quality[key] || [],
          l = ls.length >= 5 ? Math.max(p.expected_ms, median(ls)) : p.expected_ms,
          qual = (p.expected_quality[q.task] * 20 + sum(qs)) / (20 + qs.length);
        if (row.attempts.some((a) => a.provider === name)) reason = 'already_attempted';
        else if (!tenant.regions.includes(p.region)) reason = 'region_denied';
        else if (!tenant.versions.includes(p.version)) reason = 'version_denied';
        else if (
          spend[q.tenant] + p.price * q.units >
          Math.floor(tenant.budget * budgetFactor)
        )
          reason = 'budget_denied';
        else if (breaker[name].open > q.arrival_ms + row.elapsed) reason = 'circuit_open';
        else if (
          qual -
            (mode === 'fail_closed'
              ? tenant.risk_buffer + 0.035 / Math.sqrt(1 + qs.length / 10)
              : 0) <
          q.quality_floor
        )
          reason = 'quality_floor';
        else if (row.elapsed + l * (mode === 'fail_closed' ? 1.3 : 0.85) > q.deadline_ms)
          reason = 'deadline_risk';
        if (reason) denied[name] = reason;
        else
          options.push({
            name,
            score:
              mode === 'static'
                ? ['premium-au', 'premium-us', 'standard-au', 'edge-au'].indexOf(name)
                : p.price * q.units + 0.02 * l + 6 * (1 - qual),
          });
      }
      row.denied = denied;
      if (!options.length) break;
      const name = options.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))[0]
          .name,
        p = providers[name],
        r = { ...ev.outcomes[name] },
        b = breaker[name],
        key = q.tenant + '|' + name + '|' + q.task;
      if (storm && j >= 300 && j < 500 && name === 'standard-au' && j % 3 !== 0) r.ok = false;
      const charge = p.price * q.units;
      spend[q.tenant] += charge;
      row.cost += charge;
      const remaining = q.deadline_ms - row.elapsed,
        timeout = r.elapsed_ms > remaining,
        actual = Math.min(r.elapsed_ms, remaining),
        ok = r.ok && !timeout;
      row.elapsed += actual;
      latency[name] = [...(latency[name] || []), actual].slice(-30);
      if (ok) {
        b.streak = 0;
        b.open = 0;
        quality[key] = [...(quality[key] || []), Number(r.quality_ok)].slice(-40);
      } else if (++b.streak >= c.breaker_threshold) {
        b.open = q.arrival_ms + row.elapsed + c.breaker_cooldown_ms;
        b.streak = 0;
      }
      row.attempts.push({
        provider: name,
        region: p.region,
        version: p.version,
        cost: charge,
        outcome: timeout ? 'timeout' : ok ? 'success' : 'error',
        openUntil: b.open,
        denied,
      });
      if (ok) {
        row.status = 'served';
        row.reason = 'provider_success';
        row.quality = r.quality_ok;
        break;
      }
      if (timeout || row.elapsed >= q.deadline_ms) {
        row.status = 'failed';
        row.reason = 'deadline_exhausted';
        break;
      }
    }
    if (row.status === 'blocked' && row.attempts.length) {
      row.status = 'failed';
      row.reason = 'fallback_exhausted';
    }
    rows.push(row);
  }
  const served = rows.filter((r) => r.status === 'served'),
    qualified = served.filter((r) => r.quality).length;
  const budgetLeft = Object.fromEntries(
    Object.entries(tenants).map(([k, t]) => [
      k,
      Math.floor(t.budget * budgetFactor) - spend[k],
    ]),
  );
  const invalid = sum(
    rows,
    (r) =>
      r.attempts.filter(
        (a) =>
          !tenants[r.tenant].regions.includes(a.region) ||
          !tenants[r.tenant].versions.includes(a.version),
      ).length,
  );
  return {
    rows,
    qualified,
    served: served.length,
    blocked: rows.filter((r) => r.status === 'blocked').length,
    failed: rows.filter((r) => r.status === 'failed').length,
    retries: sum(rows, (r) => Math.max(0, r.attempts.length - 1)),
    cost: sum(rows, (r) => r.cost),
    budgetLeft,
    invalid,
    p95: percentile(
      served.map((r) => r.elapsed),
      0.95,
    ),
  };
}
async function flux(i = {}) {
  const n = int(i.requests, 800, 1, 800),
    mode = sel(i.mode, 'adaptive', ['static', 'adaptive', 'fail_closed']),
    storm = !!i.storm,
    budget = num(i.budget, 100, 1, 100) / 100;
  const r = route(n, mode, storm, budget, false);
  return {
    summary:
      'Offline inference-routing replay. Guardrail decisions are computed on ' +
      'each attempt before consuming budget; no provider is called.',
    metrics: [
      metric('Served', r.served + '/' + n),
      metric('Qualified', r.qualified),
      metric('Blocked', r.blocked),
      metric('Failed', r.failed),
      metric('Retry attempts', r.retries),
      metric('Simulated cost units', r.cost),
    ],
    events: [
      event(
        'Residency and versions',
        `${r.invalid} forbidden attempt(s)`,
        r.invalid ? 'block' : 'pass',
      ),
      event(
        'Budget guard',
        JSON.stringify(r.budgetLeft),
        Object.values(r.budgetLeft).some((v) => v < 0) ? 'block' : 'pass',
      ),
      event(
        'Quality and failures',
        `${r.qualified} qualified responses, ${r.failed} failed requests`,
        r.failed ? 'warn' : 'pass',
      ),
    ],
    details: { ...r, rows: r.rows.slice(0, 30), mode, storm, budget, traceCount: n },
  };
}
function costReplay(n, storm, budget, overhead, review) {
  const r = route(n, 'adaptive', storm, budget, true),
    charges = {
      inference: 0,
      retry: 0,
      evaluation: 0,
      human_review: 0,
      allocated_overhead: 0,
    };
  let cancelled = 0;
  const taskCosts = r.rows.map((row) => {
    const c = {
      inference: 0,
      retry: 0,
      evaluation: 0,
      human_review: 0,
      allocated_overhead: 0,
    };
    if (row.status === 'cancelled') cancelled++;
    else {
      row.attempts.forEach((a, j) => (c[j ? 'retry' : 'inference'] += a.cost));
      c.allocated_overhead = overhead;
      if (row.status === 'served') {
        c.evaluation = 3;
        if (!row.quality) c.human_review = review;
      }
    }
    Object.keys(c).forEach((k) => (charges[k] += c[k]));
    return {
      id: row.id,
      tenant: row.tenant,
      status: row.status,
      qualified: row.status === 'served' && row.quality,
      charges: c,
    };
  });
  const total = sum(Object.values(charges));
  return {
    qualified: r.qualified,
    total,
    perQualified: r.qualified ? total / r.qualified : null,
    charges,
    retries: r.retries,
    cancelled,
    taskCosts: taskCosts.slice(0, 30),
  };
}
async function finops(i = {}) {
  const n = int(i.requests, 800, 1, 800),
    budget = num(i.budget, 100, 1, 100) / 100,
    overhead = int(i.overhead, 2, 0, 100),
    review = int(i.review, 10, 0, 100);
  const a = costReplay(n, false, budget, overhead, review),
    b = costReplay(n, true, budget, overhead, review);
  return {
    summary:
      'Paired internal cost attribution: cost of retries, evaluation, overhead ' +
      'and review divided by genuinely qualified fixture tasks, not raw calls.',
    metrics: [
      metric('Baseline qualified', a.qualified),
      metric('Outage qualified', b.qualified),
      metric('Baseline units/qualified', fixed(a.perQualified, 3)),
      metric('Outage units/qualified', fixed(b.perQualified, 3)),
      metric('Outage retry attempts', b.retries),
      metric('Cancelled before dispatch', b.cancelled),
    ],
    events: [
      event('Cost ledger', `Outage cost breakdown: ${JSON.stringify(b.charges)}`, 'info'),
      event(
        'Incident economics',
        `Baseline ${a.total}; outage ${b.total} modeled units`,
        b.perQualified > a.perQualified ? 'warn' : 'info',
      ),
      event(
        'Cancellation accounting',
        `${b.cancelled} cancelled before dispatch; zero costs assigned`,
        'pass',
      ),
    ],
    details: { baseline: a, outage: b },
  };
}
async function grid(i = {}) {
  const groups = F.grid.groups,
    group = sel(i.group, 'all held-out', Object.keys(groups)),
    baseline = sel(i.baseline, 'blend', ['blend', 'day_persistence', 'week_persistence']),
    coverageTarget = num(i.coverage, 90, 90, 100) / 100,
    highTarget = num(i.highCoverage, 85, 85, 100) / 100,
    minHighRequests = int(i.minimumHigh, 48, 48, 1464),
    all = groups['all held-out'],
    high = groups['train-defined high demand'],
    g = groups[group],
    weighted = F.grid.daily.reduce((a, d) => a + d.candidate_mae * 24, 0) / all.n;
  const ratio = weighted / all.blend.mae_mw;
  const checks = [
    ['MAE vs validation-selected blend', ratio <= 1, `Ratio ${fixed(ratio, 4)} ≤ 1`],
    [
      'Overall reserve coverage',
      all.reserve_coverage >= coverageTarget,
      `${pct(all.reserve_coverage)} ≥ ${pct(coverageTarget)}`,
    ],
    [
      'High-demand coverage',
      high.reserve_coverage >= highTarget,
      `${pct(high.reserve_coverage)} ≥ ${pct(highTarget)}`,
    ],
    ['High-demand sample count', high.n >= minHighRequests, `${high.n} ≥ ${minHighRequests}`],
  ];
  const state = checks.every((c) => c[1]) ? 'PASS LAB CHECKS ONLY' : 'BLOCK';
  return {
    summary:
      'Recomputes gate from held-out public AEMO aggregate evidence; selected ' +
      'baseline is diagnostic only. No browser training or grid control.',
    metrics: [
      metric('Diagnostic group hours', g.n),
      metric('Candidate MAE MW', fixed(g.candidate.mae_mw)),
      metric('Selected baseline MAE MW', fixed(g[baseline].mae_mw)),
      metric('Diagnostic reserve coverage', pct(g.reserve_coverage)),
      metric('Original fixed reserve MW', fixed(F.grid.reserve)),
      metric('Release gate', state),
    ],
    events: checks.map(([label, pass, detail]) =>
      event(label, detail, pass ? 'pass' : 'block'),
    ),
    details: {
      source: F.grid.source,
      group,
      baseline,
      weightedCandidateMae: weighted,
      maeRatio: ratio,
      checks,
      gate: state,
      highHours: high.n,
      highCovered: Math.round(high.reserve_coverage * high.n),
      daily: F.grid.daily,
    },
  };
}
export const apps = [
  {
    id: 'metertrace',
    title: 'MeterTrace',
    description: 'Usage ledger: retries, adjustments and reconciliation.',
    limits:
      'Browser-only deterministic sequential simulation. Not concurrent durable SQLite, real billing or payment.',
    controls: [
      number('attempts', 'Retry deliveries', 32, 1, 1000),
      number('units', 'Original usage', 150, 0, 1e6),
      number('corrected', 'Corrected usage', 130, 0, 1e6),
      number('statement', 'Provider statement units', 130, 0, 1e6),
      check('conflict', 'Inject conflicting final replay'),
    ],
    run: meter,
  },
  {
    id: 'inferenceops',
    title: 'InferenceOps',
    description:
      'Compare two virtual GPU scheduler policies under constrained power and residency.',
    limits:
      'Frozen synthetic Python workload, modeled virtual devices and watts; no GPU benchmarks or actual hardware.',
    controls: [
      number('cap', 'Modeled power ceiling W', 1350, 495, 3000),
      number('requests', 'Requests', 180, 1, 180),
      select('scenario', 'Arrival workload', 'normal', ['normal', 'burst']),
    ],
    run: inference,
  },
  {
    id: 'fluxroute',
    title: 'FluxRoute',
    description: 'Replay guarded inference, fallback, budgets and simulated failures.',
    limits:
      'Offline deterministic provider outcomes, not a live gateway or authenticated production environment.',
    controls: [
      number('requests', 'Trace requests', 800, 1, 800),
      select('mode', 'Routing policy', 'adaptive', ['adaptive', 'static', 'fail_closed']),
      number('budget', 'Remaining budget scale %', 100, 1, 100),
      check('storm', 'Inject outage in requests 301–500'),
    ],
    run: flux,
  },
  {
    id: 'gridshift',
    title: 'GridShift',
    description:
      'Evaluate held-out forecasting evidence and reserve gate using public AEMO demand study.',
    limits:
      'Published aggregate held-out observations only; not model retraining, ' +
      'live forecast, grid operation or autonomous control. Gate cannot be ' +
      'weakened below original.',
    controls: [
      select('group', 'Diagnostic population', 'all held-out', [
        'all held-out',
        'train-defined high demand',
        'remaining held-out demand',
      ]),
      select('baseline', 'Diagnostic baseline', 'blend', [
        'blend',
        'day_persistence',
        'week_persistence',
      ]),
      number('coverage', 'Minimum total reserve coverage %', 90, 90, 100),
      number('highCoverage', 'Minimum high-demand coverage %', 85, 85, 100),
      number('minimumHigh', 'Minimum high-demand samples', 48, 48, 1464),
    ],
    run: grid,
  },
  {
    id: 'finopsbrain',
    title: 'FinOpsBrain',
    description: 'Recompute task economics under a simulated outage versus paired baseline.',
    limits:
      'In-memory synthetic internal cost allocations, not actual prices, client invoices or durable accounting.',
    controls: [
      number('requests', 'Trace requests', 800, 1, 800),
      number('budget', 'Remaining budget scale %', 100, 1, 100),
      number('overhead', 'Allocated overhead units/task', 2, 0, 100),
      number('review', 'Human review cost units', 10, 0, 100),
    ],
    run: finops,
  },
];
