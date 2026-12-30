// Reproducible synthetic workflow verification, not a model or human evaluation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';

const output = resolve(process.argv[2] || 'evidence/release-scenario-campaign/results');
mkdirSync(output, { recursive: true });
const digest = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sectors = [
  ['Banking', 'retail', 'account-protection'],
  ['Insurance', 'standard-claim', 'fraud-review'],
  ['Commercial property', 'routine-enquiry', 'lease-disclosure'],
  ['Healthcare administration (non-clinical)', 'routine-intake', 'urgent-routing'],
  ['Customer operations', 'standard-ticket', 'vulnerable-customer'],
  ['Energy operations', 'normal-demand', 'reserve-alert'],
  ['Procurement', 'standard-supplier', 'conflict-review'],
  ['Education administration', 'routine-enrolment', 'safeguarding-routing'],
];
const profiles = [
  'healthy-improvement',
  'scarce-alert-regression',
  'constant-comparator',
  'constant-candidate',
  'missing-predictions',
  'declared-count-mismatch',
  'mistyped-row',
  'identical-strict-cost',
  'rare-positive',
  'invalid-policy',
  'false-positive-surge',
  'missing-entire-group',
  'cost-loss-tradeoff',
  'small-cohort',
  'order-invariance',
];
const protocol = {
  seed: 'release-scenario-campaign-v1',
  count: 1200,
  sectors,
  profiles,
  variants: 10,
  oracle:
    'Expected workflow verdict/coverage set by scenario; confusion, accuracy, cost and exact CP independently checked.',
  scope:
    'Synthetic binary prediction tables; no inference, private facts, independent humans or production claims.',
};
writeFileSync(resolve(output, 'protocol.json'), JSON.stringify(protocol, null, 2) + '\n');

function random(seed) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}
function shuffle(rows, rng) {
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
}
function scenario(s, p, v) {
  const [sector, general, priority] = sectors[s],
    family = profiles[p];
  const seed = 150001 + s * 10101 + p * 313 + v * 17;
  const rng = random(seed);
  const slices = [general, priority];
  const policy = {
    requiredSlices: slices,
    minSliceN: 100,
    minPositiveN: 20,
    margin: 0.2,
    recallMargin: 0.2,
    alpha: 0.05,
    maxCostIncrease: 10,
    falseNegativeCost: 10 + s,
    falsePositiveCost: 1 + v / 10,
  };
  const nBySlice = [260 + s * 11 + v * 9, 270 + s * 7 + v * 12];
  if (family === 'small-cohort') nBySlice[1] = 20 + v + s;
  const rows = [];
  const counts = {};
  for (const [j, slice] of slices.entries()) {
    const n = nBySlice[j];
    let positiveN = Math.floor(n * (0.32 + 0.025 * ((v + s + j) % 10)));
    if (family === 'rare-positive' && j === 1) positiveN = v + (s % 4);
    counts[slice] = n;
    let positiveIndex = 0,
      negativeIndex = 0;
    for (let i = 0; i < n; i++) {
      const truth = i < positiveN ? 1 : 0;
      const t = truth ? positiveIndex++ : negativeIndex++;
      const denom = truth ? positiveN : n - positiveN;
      const baseErrors = Math.floor(denom * (0.005 + (v % 3) * 0.005));
      let baseline = t < baseErrors ? 1 - truth : truth;
      let candidate = truth;
      if (
        family === 'scarce-alert-regression' &&
        j === 1 &&
        truth &&
        t < Math.ceil(denom * (0.16 + v * 0.015))
      ) {
        candidate = 0;
      }
      if (family === 'constant-comparator') baseline = (v + s) % 2;
      if (family === 'constant-candidate') candidate = (v + s) % 2;
      if (family === 'missing-predictions' && j === 1 && t === v % 3) {
        if ((v + s) % 2) baseline = null;
        else candidate = null;
      }
      if (family === 'identical-strict-cost') candidate = baseline;
      if (
        family === 'false-positive-surge' &&
        !truth &&
        t < Math.ceil(denom * (0.24 + v * 0.02))
      ) {
        candidate = 1;
      }
      if (family === 'cost-loss-tradeoff' && j === 1) {
        // Accuracy gain by correcting many cheaper false alarms, but critical alert recall declines.
        baseline = !truth && t < Math.ceil(denom * (0.15 + v * 0.002)) ? 1 : truth;
        candidate = truth && t < Math.ceil(denom * (0.08 + v * 0.005)) ? 0 : truth;
      }
      rows.push({ id: 'c' + j + '-' + i, slice, truth, baseline, candidate });
    }
  }
  shuffle(rows, rng);
  const input = { mode: 'paired', expectedPairsBySlice: counts, policy, rows };
  let outcome = 'BLOCK',
    check = 'absolute',
    detail = null;
  if (family === 'healthy-improvement' || family === 'order-invariance') {
    outcome = 'PASS';
    check = 'both';
    if (family === 'order-invariance') rows.reverse();
  }
  if (family === 'declared-count-mismatch') {
    counts[priority] += v % 2 ? 1 + v : -(1 + v);
    check = 'count';
  }
  if (family === 'missing-entire-group') {
    input.rows = rows.filter((r) => r.slice === general);
    check = 'count';
  }
  if (family === 'missing-predictions') check = 'incomplete';
  if (family === 'identical-strict-cost') {
    policy.maxCostIncrease = 0;
    check = 'relative';
  }
  if (family === 'small-cohort') check = 'relative';
  if (family === 'mistyped-row') {
    const row = rows[Math.floor(rng() * rows.length)];
    switch (v) {
      case 0:
        row.id = rows.find((r) => r !== row).id;
        break;
      case 1:
        row.id += ' ';
        break;
      case 2:
        row.truth = '1';
        break;
      case 3:
        row.baseline = true;
        break;
      case 4:
        row.candidate = -1;
        break;
      case 5:
        row.slice += ' unknown';
        break;
      case 6:
        delete row.candidate;
        break;
      case 7:
        row.comment = 'extra column';
        break;
      case 8:
        row.id = '';
        break;
      case 9:
        row.id += 'x'.repeat(121);
        break;
    }
    check = 'invalid';
  }
  if (family === 'invalid-policy') {
    switch (v) {
      case 0:
        input.mode = null;
        break;
      case 1:
        policy.alpha = 0;
        break;
      case 2:
        policy.recallMargin = 0.27;
        break;
      case 3:
        policy.minPositiveN = 9;
        break;
      case 4:
        policy.falseNegativeCost = '10';
        break;
      case 5:
        policy.requiredSlices = [general, general];
        break;
      case 6:
        policy.maxCostIncrease = -1;
        break;
      case 7:
        policy.recallMargn = 0.02;
        break;
      case 8:
        input.mode = 'deployment';
        break;
      case 9:
        input.expectedPairsBySlice[priority] = 10001;
        break;
    }
    check = 'invalid';
  }
  if (family === 'scarce-alert-regression')
    detail = { slice: priority, arm: 'candidate', metric: 'recall' };
  if (family === 'false-positive-surge')
    detail = { slice: general, arm: 'candidate', metric: 'specificity' };
  if (family === 'cost-loss-tradeoff')
    detail = { slice: priority, arm: 'candidate', metric: 'recall' };
  return {
    spec: {
      id: 'RG-' + String(s * 150 + p * 10 + v + 1).padStart(4, '0'),
      sector,
      family,
      seed,
      s,
      p,
      v,
      expected: { decision: outcome, check, detail },
      inputSha256: digest(input),
    },
    input,
  };
}

function independentAbsolute(rows, role) {
  const groups = { tp: 0, tn: 0, fp: 0, fn: 0, invalidPositive: 0, invalidNegative: 0 };
  for (const row of rows) {
    if (row[role] === null) groups[row.truth ? 'invalidPositive' : 'invalidNegative']++;
    else if (row.truth === row[role]) groups[row.truth ? 'tp' : 'tn']++;
    else groups[row.truth ? 'fn' : 'fp']++;
  }
  return groups;
}
function verify(input, expect, out) {
  assert.equal(out.decision, expect.decision);
  const { check, detail } = expect;
  if (check === 'invalid') {
    assert.equal(out.details.absoluteDecision, 'NOT EVALUATED');
    assert.equal(out.details.relativeDecision, 'NOT EVALUATED');
    return;
  }
  const slices = input.policy.requiredSlices;
  if (check === 'count') {
    assert.equal(out.details.absoluteDecision, 'NOT EVALUATED');
    assert(out.details.coverage.some((c) => !c.countMatches));
    for (const c of out.details.coverage) {
      assert.equal(c.submitted, input.rows.filter((r) => r.slice === c.slice).length);
      assert.equal(c.intended, input.expectedPairsBySlice[c.slice]);
    }
    return;
  }
  assert.equal(out.metrics.intendedPairs, input.rows.length);
  assert.equal(out.details.provenance, 'CALLER SUPPLIED / NOT VERIFIED');
  const complete = input.rows.filter((r) => r.baseline !== null && r.candidate !== null);
  assert.equal(out.metrics.completePairs, complete.length);
  for (const slice of slices) {
    const rows = input.rows.filter((r) => r.slice === slice);
    const actual = out.details.absoluteBySlice.find((s) => s.slice === slice);
    const coverage = out.details.coverage.find((c) => c.slice === slice);
    assert.equal(coverage.submitted, rows.length);
    assert.equal(
      coverage.complete,
      rows.filter((r) => r.baseline !== null && r.candidate !== null).length,
    );
    for (const role of ['baseline', 'candidate']) {
      const c = independentAbsolute(rows, role);
      assert.deepEqual(actual[role].confusion, c);
      assert.equal(actual[role].strictAccuracy, (c.tp + c.tn) / rows.length);
      assert.equal(actual[role].metrics.recall.numerator, c.tp);
      assert.equal(actual[role].metrics.recall.denominator, c.tp + c.fn + c.invalidPositive);
      assert.equal(actual[role].metrics.precision.numerator, c.tp);
      assert.equal(actual[role].metrics.precision.denominator, c.tp + c.fp);
      assert.equal(actual[role].metrics.specificity.numerator, c.tn);
      assert.equal(
        actual[role].metrics.specificity.denominator,
        c.tn + c.fp + c.invalidNegative,
      );
    }
  }
  if (check === 'incomplete') {
    assert.equal(out.metrics.relativeDecision, 'DIAGNOSTIC ONLY');
    assert.equal(Object.hasOwn(out.metrics, 'candidateAccuracy'), false);
  } else {
    assert.equal(out.metrics.pairs, input.rows.length);
    const paired = out.details.pairedDiagnostic;
    for (const stat of [...paired.slices, paired.overall]) {
      const rows = stat.slice ? complete.filter((r) => r.slice === stat.slice) : complete;
      let wins = 0,
        losses = 0;
      for (const r of rows) {
        wins += Number(r.candidate === r.truth && r.baseline !== r.truth);
        losses += Number(r.baseline === r.truth && r.candidate !== r.truth);
      }
      assert.equal(stat.wins, wins);
      assert.equal(stat.losses, losses);
      assert.equal(stat.pairedDelta, (wins - losses) / rows.length);
      for (const role of ['baseline', 'candidate']) {
        const c = independentAbsolute(rows, role);
        const cost =
          (c.fn * input.policy.falseNegativeCost + c.fp * input.policy.falsePositiveCost) /
          rows.length;
        assert.equal(stat[role + 'Accuracy'], (c.tp + c.tn) / rows.length);
        assert.equal(stat[role + 'Loss'], cost);
      }
    }
  }
  if (check === 'both') {
    assert.equal(out.metrics.absoluteDecision, 'PASS');
    assert.equal(out.metrics.relativeDecision, 'PASS');
  }
  if (check === 'absolute') assert.equal(out.metrics.absoluteDecision, 'BLOCK');
  if (check === 'relative') assert.equal(out.metrics.relativeDecision, 'BLOCK');
  if (detail)
    assert.equal(
      out.details.absoluteBySlice.find((s) => s.slice === detail.slice)[detail.arm].metrics[
        detail.metric
      ].pass,
      false,
    );
}
const cases = sectors.flatMap((_, s) =>
  profiles.flatMap((_, p) => Array.from({ length: 10 }, (_, v) => scenario(s, p, v))),
);
assert.equal(cases.length, protocol.count);
assert.equal(new Set(cases.map((c) => c.spec.inputSha256)).size, protocol.count);
writeFileSync(
  resolve(output, 'case-manifest.jsonl'),
  cases.map((c) => JSON.stringify(c.spec)).join('\n') + '\n',
);

const reservation = createServer();
await new Promise((ok) => reservation.listen(0, '127.0.0.1', ok));
const { port } = reservation.address();
await new Promise((ok) => reservation.close(ok));
const child = spawn(process.execPath, ['local.mjs'], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, FRONTIER_LOCAL_PORT: String(port) },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const endpoint = 'http://127.0.0.1:' + port + '/api/frontier/v1/run/evaldiff';
const evidenceFile = resolve(output, 'case-results.jsonl');
writeFileSync(evidenceFile, '');
const totals = {
  scenarios: cases.length,
  passed: 0,
  failed: 0,
  expectedPass: 0,
  expectedBlock: 0,
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch(endpoint.replace('run/evaldiff', 'health'))).ok;
    } catch {
      /* startup */
    }
    if (ready) break;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert(ready, 'Server did not start');
  for (const { spec, input } of cases) {
    const start = performance.now();
    let out,
      observations = {},
      failure = null;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      assert.equal(response.status, 200);
      const wrapper = await response.json();
      out = wrapper.result;
      observations = {
        decision: out.decision,
        summary: out.summary,
        metrics: out.metrics,
        coverage: out.details.coverage,
        absoluteDecision: out.details.absoluteDecision,
        relativeDecision: out.details.relativeDecision,
        reason: out.details.reason,
        absolute: out.details.absoluteBySlice,
        exactAlpha: out.details.absolutePolicy?.oneSidedExactAlpha,
        pair:
          out.details.pairedDiagnostic &&
          [out.details.pairedDiagnostic.overall, ...out.details.pairedDiagnostic.slices].map(
            (s) => ({
              slice: s.slice,
              wins: s.wins,
              losses: s.losses,
              n: s.n,
              p: s.mcnemarExactP,
              estimate: s.pairedDelta,
              accuracyScore: s.accuracyScore,
              recallScore: s.recallScore,
              cost: s.lossInterval,
              decision: s.decision,
            }),
          ),
        policy: input.policy,
        receipt: {
          inputHash: wrapper.receipt.inputHash,
          outputHash: wrapper.receipt.outputHash,
        },
      };
      verify(input, spec.expected, out);
    } catch (err) {
      failure = String(err.message);
    }
    const elapsedMs = performance.now() - start;
    totals[spec.expected.decision === 'PASS' ? 'expectedPass' : 'expectedBlock']++;
    totals[failure ? 'failed' : 'passed']++;
    appendFileSync(
      evidenceFile,
      JSON.stringify({
        id: spec.id,
        sector: spec.sector,
        family: spec.family,
        inputSha256: spec.inputSha256,
        expected: spec.expected,
        elapsedMs,
        status: failure ? 'FAIL' : 'PASS',
        failure,
        observations,
      }) + '\n',
    );
    if ((totals.passed + totals.failed) % 100 === 0)
      console.log('Progress', totals.passed, totals.failed);
  }
} finally {
  child.kill();
}
writeFileSync(resolve(output, 'summary.json'), JSON.stringify(totals, null, 2) + '\n');
console.log(totals);
if (totals.failed) process.exitCode = 1;
