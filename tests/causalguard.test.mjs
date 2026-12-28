import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, estimateATE, estimateDiD, run } from '../apps/causalguard.mjs';
test('Simpson reversal adjusted estimate', async () => {
  let r = await run();
  assert.equal(r.decision, 'ESTIMATE');
  assert.equal(r.metrics.ate, 10);
  assert.equal(r.metrics.unadjusted, -26);
  assert.equal(r.metrics.simpson, true);
  assert.equal(r.metrics.smdAfter, 0);
});
test('missing overlap refuses', () =>
  assert.equal(
    estimateATE(fixture().filter((r) => r.stratum === 'L' || r.treatment)).decision,
    'REFUSE',
  ));
test('duplicate IDs rejected', () =>
  assert.equal(estimateATE([...fixture(), fixture()[0]]).decision, 'REFUSE'));
test('NaN input rejected', () =>
  assert.equal(
    estimateATE(fixture().map((r) => ({ ...r, outcome: NaN }))).decision,
    'REFUSE',
  ));
test('residual imbalance gate', () => {
  let r = fixture().map((r) => ({ ...r, x: r.x + r.treatment }));
  assert.match(estimateATE(r).summary, /imbalance/);
});
test('small cells refused', () =>
  assert.equal(
    estimateATE(fixture().filter((r, i) => i < 2 || r.stratum === 'H')).decision,
    'REFUSE',
  ));
test('confidence interval encloses estimate', () => {
  let r = estimateATE(fixture());
  assert.ok(r.metrics.ci95[0] < 10 && r.metrics.ci95[1] > 10);
});
test('DiD fixture matches effect', async () => {
  let r = await run({ method: 'did' });
  assert.equal(r.metrics.att, 4);
  assert.equal(r.decision, 'ESTIMATE');
});
test('pretrend violation', () => {
  let rows = Array.from({ length: 40 }, (_, i) => ({
    id: String(i),
    treatment: i < 20 ? 1 : 0,
    pre2: 0,
    pre1: i < 20 ? 5 : 0,
    post: 10,
  }));
  assert.match(estimateDiD(rows).summary, /Pre-trend/);
});
test('pretrend uncertainty fails even with zero mean', () => {
  let rows = Array.from({ length: 40 }, (_, i) => ({
    id: String(i),
    treatment: i < 20 ? 1 : 0,
    pre2: 0,
    pre1: i < 20 ? (i % 2 ? 10 : -10) : 0,
    post: 10,
  }));
  assert.equal(estimateDiD(rows).decision, 'REFUSE');
});
test('missing panel measurement rejected', () =>
  assert.equal(
    estimateDiD(
      Array.from({ length: 40 }, (_, i) => ({
        id: String(i),
        treatment: i < 20 ? 1 : 0,
        pre1: 1,
        post: 10,
      })),
    ).decision,
    'REFUSE',
  ));
