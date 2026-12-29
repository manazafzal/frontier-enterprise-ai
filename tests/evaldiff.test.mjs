import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  wilson,
  mcnemar,
  tango,
  klEventInterval,
  evaluate,
  fixture,
  run,
} from '../apps/evaldiff.mjs';
test('Wilson all successes/failures not degenerate', () => {
  assert.ok(wilson(10, 10)[0] < 1);
  assert.ok(wilson(0, 10)[1] > 0);
  assert.throws(() => wilson(11, 10));
});
test('Wilson known 5/10 reference', () => {
  const [a, b] = wilson(5, 10);
  assert.ok(Math.abs(a - 0.236593) < 1e-6);
  assert.ok(Math.abs(b - 0.763407) < 1e-6);
});
test('exact McNemar known discordance (0,10)', () =>
  assert.equal(Math.round(mcnemar(0, 10) * 1024), 2));
test('McNemar symmetric and zero discordances', () => {
  assert.equal(mcnemar(10, 0), mcnemar(0, 10));
  assert.equal(mcnemar(0, 0), 1);
  assert.ok(Math.abs(mcnemar(4, 6) - 0.75390625) < 1e-12);
});
test('large McNemar stable near null', () => assert.ok(mcnemar(10000, 10000) > 0.999999));
test('bundled fixture fails priority slice', () => {
  const r = evaluate(fixture());
  assert.equal(r.decision, 'BLOCK');
  assert.equal(r.worstSlice, 'priority');
  // Standard accuracy improves, but rare unobserved cost harms are not excluded
  // at the unchanged default of zero allowed population cost increase.
  assert.equal(r.slices[0].decision, 'BLOCK');
  assert.deepEqual(r.slices[0].reasons, [
    'cost-weighted loss upper confidence bound exceeds tolerance',
  ]);
  assert.ok(r.slices[1].reasons.includes('recall non-inferiority not demonstrated'));
});
test('strong candidate on two sufficiently sized slices passes', () => {
  const rows = fixture().map((r, i) => ({
    ...r,
    baseline: i % 4 < 2 ? 1 - r.truth : r.truth,
    candidate: r.truth,
  }));
  assert.equal(evaluate(rows).decision, 'PASS');
});
test('missing required slice blocks', () =>
  assert.equal(evaluate(fixture().filter((r) => r.slice === 'standard')).decision, 'BLOCK'));
test('duplicate IDs rejected', () =>
  assert.throws(() => evaluate([fixture()[0], fixture()[0]])));
test('invalid inputs prevented from release', async () => {
  assert.equal((await run({ rows: [] })).decision, 'BLOCK');
  assert.equal(
    (
      await run({
        rows: [{ id: 'a', slice: 'standard', truth: 1, baseline: 1, candidate: '1' }],
      })
    ).decision,
    'BLOCK',
  );
});
test('undeclared slices rejected', () =>
  assert.throws(() => evaluate([{ ...fixture()[0], slice: 'other' }])));
test('one class slice blocks despite perfect scores', () =>
  assert.equal(
    evaluate(fixture().map((r) => ({ ...r, truth: 1, baseline: 1, candidate: 1 }))).decision,
    'BLOCK',
  ));
test('insufficient slice blocks even perfect scores', () =>
  assert.equal(
    evaluate(
      fixture()
        .slice(0, 20)
        .map((r) => ({ ...r, candidate: r.truth })),
    ).decision,
    'BLOCK',
  ));
test('reject NaN loss matrix', () =>
  assert.throws(() => evaluate(fixture(), { falseNegativeCost: NaN })));

const exactWithin = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
test('Tango score inversion against independently optimized constrained likelihood references', () => {
  // Independent scipy.optimize derivative bisection and brentq, norm.isf(.025).
  for (const [w, l, n, lower, upper] of [
    [40, 20, 160, 0.03086453313308734, 0.21806424416682055],
    [5, 2, 50, -0.053326823160159104, 0.18242026660133911],
    [0, 12, 50, -0.37412683757930487, -0.14297391396944237],
    [74, 31, 800, 0.029211054212299498, 0.07945852496577065],
  ]) {
    const result = tango(w, l, n);
    exactWithin(result.lower, lower);
    exactWithin(result.upper, upper);
  }
});
test('Tango no discordance matches analytic score interval, no zero-width certainty', () => {
  for (const n of [100, 800]) {
    const a = tango(0, 0, n),
      bound = a.z ** 2 / (n + a.z ** 2);
    exactWithin(a.lower, -bound);
    exactWithin(a.upper, bound);
    assert.ok(a.lower < 0 && a.upper > 0);
  }
});
test('Tango boundary all wins/losses and symmetry', () => {
  const win = tango(100, 0, 100),
    loss = tango(0, 100, 100);
  assert.equal(win.upper, 1);
  assert.equal(loss.lower, -1);
  exactWithin(win.lower, -loss.upper);
  const a = tango(11, 3, 100),
    b = tango(3, 11, 100);
  exactWithin(a.lower, -b.upper);
  exactWithin(a.upper, -b.lower);
  assert.throws(() => tango(2, 3, 4));
  assert.throws(() => tango(0, 0, 0));
  assert.throws(() => tango(0, 0, 20, 1));
});
test('KL loss event bounds have exact zero/all-event limits and do not collapse', () => {
  const tail = 0.001,
    n = 100;
  const zero = klEventInterval(0, n, tail),
    all = klEventInterval(n, n, tail);
  assert.equal(zero.lower, 0);
  assert.equal(all.upper, 1);
  exactWithin(zero.upper, 1 - tail ** (1 / n));
  exactWithin(all.lower, tail ** (1 / n));
  assert.throws(() => klEventInterval(n + 1, n, tail));
});
test('KL inversion achieves conservative finite-sample event coverage on enumerated binomials', () => {
  const n = 20,
    tail = 0.005;
  for (const probability of [0.001, 0.01, 0.05, 0.1, 0.3, 0.5, 0.8, 0.99, 0.999]) {
    let lowerMiss = 0,
      upperMiss = 0;
    let mass = (1 - probability) ** n;
    for (let k = 0; k <= n; k++) {
      const interval = klEventInterval(k, n, tail);
      if (interval.lower > probability) lowerMiss += mass;
      if (interval.upper < probability) upperMiss += mass;
      mass *= (((n - k) / (k + 1)) * probability) / (1 - probability);
    }
    assert.ok(lowerMiss <= tail + 1e-12 && upperMiss <= tail + 1e-12);
  }
});
const identical = (n, slice = 'standard') =>
  Array.from({ length: n }, (_, i) => ({
    id: slice + '-' + i,
    slice,
    truth: i % 2,
    baseline: i % 2,
    candidate: i % 2,
  }));
// Demonstration thresholds predeclared for both fixed sample sizes. Nonzero
// loss tolerance is necessary for a statistical claim under nonzero uncertainty;
// the default maxCostIncrease remains zero and is tested separately.
const examplePolicy = {
  requiredSlices: ['standard'],
  margin: 0.1,
  recallMargin: 0.15,
  maxCostIncrease: 0.8,
};
for (const n of [100, 800]) {
  test(`identical n=${n} passes configured non-inferiority and cost bounds`, () => {
    const r = evaluate(identical(n), examplePolicy);
    assert.equal(r.overall.n, n);
    assert.equal(r.overall.wins, 0);
    assert.equal(r.overall.losses, 0);
    assert.equal(r.decision, 'PASS');
    assert.ok(r.overall.simultaneousLowerBound >= -0.1);
    assert.ok(r.overall.recallScore.lower >= -0.15);
    assert.ok(r.overall.lossInterval.upper > 0 && r.overall.lossInterval.upper <= 0.8);
    assert.equal(r.overall.deltaLoss, 0);
    assert.equal(r.multiplicity.endpointCount, 6);
    assert.equal(r.multiplicity.endpointAlpha, 0.05 / 6);
  });
  test(`identical n=${n} with two predeclared slices also passes each slice`, () => {
    const r = evaluate([...identical(n), ...identical(n, 'priority')], {
      ...examplePolicy,
      requiredSlices: ['standard', 'priority'],
    });
    assert.equal(r.decision, 'PASS');
    assert.equal(r.overall.n, 2 * n);
    assert.ok(r.slices.every((s) => s.n === n && s.decision === 'PASS'));
    assert.equal(r.multiplicity.endpointCount, 9);
  });
}
test('strict zero cost tolerance blocks identical observed predictions, interval stays nonzero', () => {
  const r = evaluate(identical(800), { ...examplePolicy, maxCostIncrease: 0 });
  assert.equal(r.decision, 'BLOCK');
  assert.equal(r.overall.deltaLoss, 0);
  assert.ok(r.overall.lossInterval.upper > 0);
  assert.ok(
    r.overall.reasons.includes('cost-weighted loss upper confidence bound exceeds tolerance'),
  );
});
test('scarce-group recall regression vetoes despite improving aggregate and slice accuracy', () => {
  const rows = [];
  for (const slice of ['standard', 'priority']) {
    for (let i = 0; i < 800; i++) {
      const truth = i < 80 ? 1 : 0;
      // Priority recall: baseline 85%, candidate 50%; improve negatives
      // by 120 cases so its accuracy rises, masking this serious regression.
      const baseline = truth ? +(i < 68) : +(i < 240);
      const candidate = truth ? +(i < (slice === 'priority' ? 40 : 80)) : +(i < 120);
      rows.push({ id: slice + i, slice, truth, baseline, candidate });
    }
  }
  const r = evaluate(rows, {
    ...examplePolicy,
    requiredSlices: ['standard', 'priority'],
    maxCostIncrease: 10,
  });
  const priority = r.slices.find((s) => s.slice === 'priority');
  assert.ok(r.overall.candidateAccuracy > r.overall.baselineAccuracy);
  assert.ok(priority.candidateAccuracy > priority.baselineAccuracy);
  exactWithin(priority.baselineRecall, 0.85);
  exactWithin(priority.candidateRecall, 0.5);
  assert.deepEqual(priority.reasons, ['recall non-inferiority not demonstrated']);
  assert.equal(r.decision, 'BLOCK');
});
test('missing, all-negative, all-positive and few-positive slices explain veto', () => {
  const missing = evaluate(identical(100));
  assert.deepEqual(missing.slices[1].reasons, ['missing required slice']);
  for (const truth of [0, 1]) {
    const rows = identical(100).map((x) => ({
      ...x,
      truth,
      baseline: truth,
      candidate: truth,
    }));
    const r = evaluate(rows, examplePolicy);
    assert.equal(r.decision, 'BLOCK');
    assert.ok(r.overall.reasons.includes('single-class slice'));
    if (!truth) {
      assert.equal(r.overall.recallScore, null);
      assert.ok(r.overall.reasons.includes('insufficient positive cases for recall'));
    }
  }
  const rows = identical(100).map((x, i) => ({
    ...x,
    truth: +(i === 0),
    baseline: +(i === 0),
    candidate: +(i === 0),
  }));
  const r = evaluate(rows, examplePolicy);
  assert.equal(r.decision, 'BLOCK');
  assert.ok(r.overall.reasons.includes('insufficient positive cases for recall'));
});
test('reject invalid recall policy and underflowed alpha allocation', () => {
  for (const policy of [
    { recallMargin: -1 },
    { minPositiveN: 0 },
    { alpha: Number.MIN_VALUE },
  ])
    assert.throws(() => evaluate(identical(100), { ...examplePolicy, ...policy }));
});
test('run exposes provenance, multiplicity, recall and loss uncertainty', async () => {
  const r = await run({ rows: identical(100), policy: examplePolicy });
  assert.equal(r.decision, 'PASS');
  assert.equal(r.details.provenance, 'CALLER SUPPLIED');
  assert.equal(r.details.multiplicity.endpointCount, 6);
  assert.equal(r.metrics.recallDelta, 0);
  assert.ok(r.metrics.lossUpperBound > 0);
  assert.match(r.details.method, /Tango/);
});

test('constant baseline on mixed truth blocks even a flawless candidate and permissive cost gate', () => {
  for (const answer of [0, 1]) {
    const rows = identical(800).map((r) => ({ ...r, baseline: answer }));
    const result = evaluate(rows, { ...examplePolicy, maxCostIncrease: 20 });
    assert.equal(result.decision, 'BLOCK');
    assert.ok(
      result.overall.reasons.includes(
        'one-answer baseline on mixed truth; comparison withheld',
      ),
    );
    assert.equal(result.overall.predictionCoverage.baseline.degenerateOnMixedTruth, true);
    assert.equal(result.overall.predictionCoverage.baseline.distinctLabels, 1);
    assert.equal(result.overall.predictionCoverage.candidate.distinctLabels, 2);
  }
});

test('constant candidate on mixed truth blocks even if comparative tolerances would otherwise pass', () => {
  // Baseline is deliberately worse than either constant candidate but predicts both labels.
  for (const answer of [0, 1]) {
    const rows = identical(800).map((r) => ({
      ...r,
      baseline: 1 - r.truth,
      candidate: answer,
    }));
    const result = evaluate(rows, {
      ...examplePolicy,
      recallMargin: 0.25,
      maxCostIncrease: 20,
    });
    assert.equal(result.decision, 'BLOCK');
    assert.ok(
      result.overall.reasons.includes('one-answer candidate on mixed truth; release withheld'),
    );
    assert.equal(result.overall.predictionCoverage.candidate.degenerateOnMixedTruth, true);
    assert.equal(result.overall.predictionCoverage.baseline.distinctLabels, 2);
    const expectedRecall = answer === 1 ? 1 : 0;
    assert.equal(result.overall.candidateRecall, expectedRecall);
    assert.equal(result.overall.predictionCoverage.candidate.specificity, 1 - expectedRecall);
    assert.equal(result.overall.predictionCoverage.candidate.precision, answer ? 0.5 : null);
  }
});

test('both one-answer comparators explicitly block; no caller opt-out', () => {
  const rows = identical(800).map((r) => ({ ...r, baseline: 1, candidate: 1 }));
  const response = evaluate(rows, {
    ...examplePolicy,
    maxCostIncrease: 20,
    allowOneAnswer: true,
  });
  assert.equal(response.decision, 'BLOCK');
  assert.ok(
    response.overall.reasons.includes(
      'one-answer baseline on mixed truth; comparison withheld',
    ),
  );
  assert.ok(
    response.overall.reasons.includes('one-answer candidate on mixed truth; release withheld'),
  );
});

test('mixed corpus with a single-class truth slice blocks for evidence not prediction collapse', () => {
  const rows = [
    ...identical(800),
    ...identical(800, 'priority').map((r) => ({ ...r, truth: 1, baseline: 1, candidate: 1 })),
  ];
  const result = evaluate(rows, {
    ...examplePolicy,
    requiredSlices: ['standard', 'priority'],
  });
  assert.equal(result.decision, 'BLOCK');
  assert.equal(result.overall.predictionCoverage.baseline.degenerateOnMixedTruth, false);
  assert.equal(result.overall.predictionCoverage.candidate.degenerateOnMixedTruth, false);
  const priority = result.slices.find((s) => s.slice === 'priority');
  assert.ok(priority.reasons.includes('single-class slice'));
  assert.equal(priority.predictionCoverage.mixedTruth, false);
  assert.equal(priority.predictionCoverage.baseline.oneAnswerObserved, true);
  assert.equal(priority.predictionCoverage.baseline.degenerateOnMixedTruth, false);
  assert.ok(priority.reasons.every((reason) => !reason.includes('one-answer')));
});

test('mixed-truth subgroup collapse vetoes release even if overall models predict both labels', () => {
  const rows = [
    ...identical(800),
    ...identical(800, 'priority').map((r) => ({ ...r, candidate: 1 })),
  ];
  const result = evaluate(rows, {
    ...examplePolicy,
    requiredSlices: ['standard', 'priority'],
  });
  assert.equal(result.decision, 'BLOCK');
  assert.equal(result.overall.predictionCoverage.candidate.degenerateOnMixedTruth, false);
  const priority = result.slices.find((s) => s.slice === 'priority');
  assert.ok(
    priority.reasons.includes('one-answer candidate on mixed truth; release withheld'),
  );
});
