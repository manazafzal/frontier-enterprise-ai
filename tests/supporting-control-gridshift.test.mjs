import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../fixtures/gridshift-benchmark.json' with { type: 'json' };
import { historicalGate } from '../apps/gridshift-live.mjs';

const copy = () => structuredClone(fixture);
test('archived aggregate consistency retains original BLOCK, 89 misses and 7 high-demand misses', () => {
  const r = historicalGate(copy());
  assert.equal(r.decision, 'BLOCK');
  assert.equal(r.missHours, 89);
  assert.equal(r.highDemandMissHours, 7);
});
test('reject fractional coverage count rather than silently round', () => {
  const b = copy();
  b.stress_groups['train-defined high demand'].reserve_coverage = 0.126;
  assert.throws(() => historicalGate(b), /Fractional archived/);
});
test('reject individually plausible but inconsistent partition totals', () => {
  const b = copy();
  b.stress_groups['train-defined high demand'].reserve_coverage = 0.25;
  assert.throws(() => historicalGate(b), /totals disagree/);
});
test('reject holdout split count inconsistent with actual daily observations', () => {
  const b = copy();
  b.splits.holdout.hours++;
  assert.throws(() => historicalGate(b), /totals disagree/);
});
test('reject duplicate/nonchronological daily date', () => {
  const b = copy();
  b.daily[1].date = b.daily[0].date;
  assert.throws(() => historicalGate(b), /daily evidence/);
});
test('reject daily misses that agree locally but contradict total', () => {
  const b = copy();
  b.daily[0].uncovered_hours = 1;
  b.daily[0].coverage = 23 / 24;
  assert.throws(() => historicalGate(b), /aggregates disagree/);
});
test('reject holdout MAE inconsistent with included day records', () => {
  const b = copy();
  b.candidate.mae_mw -= 10;
  assert.throws(() => historicalGate(b), /aggregates disagree/);
});
