import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluate } from '../apps/evaldiff.mjs';
import { exactLower, run } from '../apps/release-gate-review.mjs';

function synthetic(baseCorrect, candidateCorrect, n = 4000) {
  return ['standard', 'priority'].flatMap((slice) =>
    Array.from({ length: n }, (_, i) => {
      const truth = i % 2,
        k = Math.floor(i / 2) % 20;
      return {
        id: slice + '-' + i,
        slice,
        truth,
        baseline: k < baseCorrect ? truth : 1 - truth,
        candidate: k < candidateCorrect ? truth : 1 - truth,
      };
    }),
  );
}
const request = (rows, n = 4000) => ({
  mode: 'paired',
  expectedPairsBySlice: { standard: n, priority: n },
  rows,
});

test('original frozen paired scorer unchanged', () => {
  const bytes = readFileSync(new URL('../apps/evaldiff.mjs', import.meta.url));
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    '0eec3cf38ed254497a3ac9a6b6caca0df53d2d480c088271b8f19ffbeb0d2554',
  );
});
test('real paired engine allows weak relative improvement; wrapper explicitly blocks it', async () => {
  const rows = synthetic(4, 8);
  assert.equal(evaluate(rows).decision, 'PASS');
  const out = await run(request(rows));
  assert.equal(out.decision, 'BLOCK');
  assert.equal(out.metrics.relativeDecision, 'PASS');
  assert.equal(out.metrics.absoluteDecision, 'BLOCK');
  assert.equal(out.metrics.baselineDisposition, 'REJECT COMPARATOR');
  assert.equal(out.metrics.candidateDisposition, 'WITHHOLD');
  assert.equal(out.details.absoluteBySlice[0].baseline.metrics.recall.value, 0.2);
  assert.equal(out.details.absoluteBySlice[0].candidate.metrics.recall.value, 0.4);
});
test('strong independently capable pair can pass this offline gate, not a production claim', async () => {
  const out = await run(request(synthetic(19, 20)));
  assert.equal(out.decision, 'PASS');
  assert.equal(out.metrics.absoluteDecision, 'PASS');
  assert.equal(out.metrics.relativeDecision, 'PASS');
  assert.match(out.summary, /offline policy only/);
});
test('fixture is labelled synthetic and is not a real-model inference', async () => {
  const out = await run({ mode: 'fixture' });
  assert.equal(out.decision, 'BLOCK');
  assert.equal(out.details.provenance, 'BUNDLED SYNTHETIC FIXTURE');
  assert.equal(out.metrics.intendedPairs, 1600);
  assert.equal(out.metrics.baselineAccuracy, 0.9);
  assert.equal(out.metrics.candidateAccuracy, 0.915);
  assert(out.limitations.some((x) => x.includes('No model inference')));
});
test('typo in policy and invalid threshold/unknown mode are rejected explicitly', async () => {
  for (const input of [
    { mode: 'fixture', policy: { recallMargn: 0.001 } },
    { mode: 'fixture', policy: { recallMargin: 2 } },
    { mode: 'fixture', policy: { alpha: 1 } },
    { mode: 'fixture', policy: { falseNegativeCost: 0, falsePositiveCost: 0 } },
    { mode: 'production' },
  ]) {
    const out = await run(input);
    assert.equal(out.decision, 'BLOCK');
    assert.equal(out.details.absoluteDecision, 'NOT EVALUATED');
    assert.match(out.summary, /Invalid review setup/);
  }
});
test('missing, excess, undeclared groups and no declared counts fail closed', async () => {
  const rows = synthetic(19, 20, 120);
  for (const input of [
    request(rows.slice(1), 120),
    request([...rows, { ...rows[0], id: 'extra' }], 120),
    { mode: 'paired', rows },
    { mode: 'paired', rows, expectedPairsBySlice: { standard: 120 } },
  ]) {
    const out = await run(input);
    assert.equal(out.decision, 'BLOCK');
    assert.equal(out.details.absoluteDecision, 'NOT EVALUATED');
  }
  const out = await run(request(rows.slice(1), 120));
  assert.equal(out.details.coverage[0].intended, 120);
  assert.equal(out.details.coverage[0].submitted, 119);
});
test('invalid null prediction remains in intended recall denominator; relative diagnostic only', async () => {
  const rows = synthetic(19, 20, 120);
  const positive = rows.find((r) => r.slice === 'priority' && r.truth === 1);
  positive.candidate = null;
  const out = await run(request(rows, 120));
  assert.equal(out.decision, 'BLOCK');
  assert.equal(out.metrics.intendedPairs, 240);
  assert.equal(out.metrics.completePairs, 239);
  assert.equal(out.metrics.relativeDecision, 'DIAGNOSTIC ONLY');
  assert.equal(Object.hasOwn(out.metrics, 'candidateAccuracy'), false);
  const candidate = out.details.absoluteBySlice.find((x) => x.slice === 'priority').candidate;
  assert.equal(candidate.valid, 119);
  assert.equal(candidate.metrics.recall.denominator, 60);
  assert.equal(candidate.metrics.recall.numerator, 59);
});
test('duplicate ID, unknown field, mixed types, and fixture with rows rejected', async () => {
  const rows = synthetic(19, 20, 120);
  const invalids = [
    request([rows[0], rows[0]], 1),
    request([{ ...rows[0], candidate: '1' }], 1),
    request([{ ...rows[0], unknown: true }], 1),
    { mode: 'fixture', rows },
  ];
  for (const input of invalids)
    assert.equal((await run(input)).details.absoluteDecision, 'NOT EVALUATED');
});
test('one-answer baseline and single-class truth block on distinct reasons', async () => {
  const rows = synthetic(19, 20, 120);
  const collapsed = rows.map((r) => ({ ...r, baseline: 1 }));
  const blocked = await run(request(collapsed, 120));
  assert.equal(blocked.decision, 'BLOCK');
  assert.equal(blocked.details.absoluteBySlice[0].baseline.labelCoverage, false);
  assert.equal(blocked.details.absoluteBySlice[0].baseline.metrics.specificity.value, 0);
  const allPositive = rows.map((r) => ({ ...r, truth: 1 }));
  const single = await run(request(allPositive, 120));
  assert.equal(single.decision, 'BLOCK');
  assert.match(
    single.details.absoluteBySlice[0].candidate.reasons.join(' '),
    /Both reference classes/,
  );
});
test('exact CP boundary tests and null prediction case with zero complete pairs', async () => {
  const a = 0.05 / 12;
  assert.equal(exactLower(0, 60, a), 0);
  assert.equal(exactLower(0, 0, a), null);
  assert(Math.abs(exactLower(60, 60, a) - Math.pow(a, 1 / 60)) < 1e-12);
  assert(exactLower(58, 60, a) >= 0.85 && exactLower(57, 60, a) < 0.85);
  const rows = synthetic(19, 20, 120).map((r) => ({ ...r, baseline: null, candidate: null }));
  const out = await run(request(rows, 120));
  assert.equal(out.decision, 'BLOCK');
  assert.equal(out.metrics.completePairs, 0);
  assert.equal(out.details.pairedDiagnostic, null);
  assert.equal(out.details.absoluteBySlice[0].candidate.metrics.precision.value, null);
});
