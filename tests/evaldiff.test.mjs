import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wilson, mcnemar, evaluate, fixture, run } from '../apps/evaldiff.mjs';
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
  assert.equal(r.slices[0].decision, 'PASS');
});
test('strong candidate on two sufficiently sized slices passes', () => {
  const rows = fixture().map((r) => ({ ...r, candidate: r.truth }));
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
