import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, estimateATE, estimateDiD } from '../apps/causalguard.mjs';

test('predeclared valid thresholds preserve exact 10-unit stratified estimate', () =>
  assert.equal(
    estimateATE(fixture(), { minCell: 5, minPropensity: 0.05, maxBalance: 0.1 }).metrics.ate,
    10,
  ));
test('NaN/Infinity support threshold never silently disables positivity control', () => {
  for (const minPropensity of [NaN, Infinity, 0])
    assert.equal(estimateATE(fixture(), { minPropensity }).decision, 'REFUSE');
});
test('fractional/boolean minimum-cell threshold refused', () => {
  for (const minCell of [2.5, true, 1])
    assert.equal(estimateATE(fixture(), { minCell }).decision, 'REFUSE');
});
test('NaN or out-of-range balance threshold refused instead of admitting unbalanced rows', () => {
  for (const maxBalance of [NaN, Infinity, -0.1, 1.1])
    assert.equal(estimateATE(fixture(), { maxBalance }).decision, 'REFUSE');
});
test('malformed ATE unit row is structured refusal not TypeError', () => {
  const rows = fixture();
  rows[0] = null;
  assert.equal(estimateATE(rows).decision, 'REFUSE');
});
test('malformed DiD unit row is structured refusal not TypeError', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    treatment: i % 2,
    pre2: 1,
    pre1: 1,
    post: 2,
  }));
  assert.equal(estimateDiD(rows).decision, 'ESTIMATE');
  rows[0] = null;
  assert.equal(estimateDiD(rows).decision, 'REFUSE');
});
