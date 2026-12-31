import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../apps/release-gate-review.mjs';
import { verifyControlReceipt } from '../apps/release-control-v1.mjs';
import { cases } from '../evidence/release-control-v1/cases.mjs';

const named = cases();
for (const c of named) {
  test(c.title, async () => {
    const out = await run(c.input);
    assert.equal(out.decision, c.expected);
    assert.equal(verifyControlReceipt(out, c.input), true);
    assert.equal(out.details.controlPolicy.policyVersion, 'release-control/v1');
    assert.equal(out.details.controlPolicy.paired.maxCostIncrease, 0);
    const control = out.details.control;
    if (c.id === '02-missing-alert') {
      const priority = control.subgroup.find((s) => s.slice === 'priority').candidate;
      assert.equal(priority.confusion.invalidPositive, 1);
      assert(priority.reasons.includes('incomplete_predictions'));
      assert.equal(priority.metrics.alertCapture.denominator, 600);
    }
    if (c.id === '03-reviewer-capacity') {
      assert.equal(out.metrics.relativeDecision, 'PASS');
      assert.equal(control.shift.decision, 'PASS');
      assert(control.subgroup.every((s) => s.candidate.reasons.join() === 'reviewerCapacity'));
    }
    if (c.id === '04-false-alarm-surge') {
      const candidate = control.subgroup[0].candidate;
      assert(candidate.metrics.accuracy.pass);
      assert(!candidate.metrics.falseAlarmRate.pass);
    }
    if (c.id === '05-quality-despite-shift') {
      assert.equal(out.metrics.relativeDecision, 'PASS');
      assert(control.subgroup.every((s) => s.baseline.decision === 'PASS' && s.candidate.decision === 'PASS'));
      assert.deepEqual(control.reasonCodes, ['DISTRIBUTION_SHIFT_OR_INSUFFICIENT_REFERENCE']);
    }
    if (c.id === '06-uci-held-out') {
      assert.equal(control.shift.referenceRows, 3823);
      assert.equal(control.shift.observedRows, 1797);
      assert.equal(control.shift.decision, 'PASS');
    }
    if (c.id === '07-uci-changed-mix') {
      assert(control.shift.mixTV > 0.30);
      assert.equal(control.shift.decision, 'BLOCK');
    }
    if (c.id === '08-banking77-repeat') {
      const all = control.subgroup.at(-1);
      assert.equal(all.baseline.confusion.tp, 111);
      assert.equal(all.candidate.confusion.tp, 42);
      assert.equal(all.candidate.metrics.alertCapture.denominator, 120);
      assert.equal(all.candidate.metrics.accuracy.numerator, 155);
      assert.equal(all.baseline.metrics.accuracy.numerator, 111);
    }
  });
}
test('unknown policy, threshold substitution and incomplete reference fail closed', async () => {
  for (const [patch, code] of [
    [{ policyVersion: 'release-control/v0' }, 'UNSUPPORTED_POLICY'],
    [{ policy: { maxCostIncrease: 1e6 } }, 'INVALID_ENVELOPE'],
    [{ reference: null }, 'MISSING_SOURCE'],
    [{ decisionAt: '2026-12-31' }, 'INVALID_TIME'],
    [{ rows: Array(10001) }, 'ROW_LIMIT'],
  ]) {
    const input = { ...named[0].input, ...patch };
    const out = await run(input);
    assert.equal(out.decision, 'BLOCK');
    assert.equal(out.details.control.reasonCodes[0], code);
    assert.equal(verifyControlReceipt(out, input), true);
  }
});
test('duplicate, overlapping IDs and missing class reference fail closed', async () => {
  for (const code of ['INVALID_REFERENCE_ROW', 'OVERLAPPING_IDS', 'DISTRIBUTION_SHIFT_OR_INSUFFICIENT_REFERENCE']) {
    const input = structuredClone(named[0].input);
    if (code === 'INVALID_REFERENCE_ROW') input.reference.rows[1].id = input.reference.rows[0].id;
    if (code === 'OVERLAPPING_IDS') input.reference.rows[0].id = input.rows[0].id;
    if (code.startsWith('DISTRIBUTION')) input.reference.rows.forEach((r) => { r.truth = 0; });
    const out = await run(input);
    assert.equal(out.decision, 'BLOCK');
    assert(out.details.control.reasonCodes.includes(code));
  }
});
test('a changed policy, prediction or receipt fails integrity verification', async () => {
  const input = named[0].input;
  const out = await run(input);
  assert.deepEqual(await run(structuredClone(input)), out);
  for (const mutate of [
    (v) => { v.details.controlPolicy.maxReviewFraction = 0.80; },
    (v) => { v.details.control.subgroup[0].candidate.confusion.tp++; },
    (v) => { v.details.controlReceipt.actor = 'unverified'; },
    (v) => { v.decision = 'BLOCK'; },
  ]) {
    const copied = structuredClone(out);
    mutate(copied);
    assert.equal(verifyControlReceipt(copied, input), false);
  }
  const changedInput = structuredClone(input);
  changedInput.rows[0].candidate = 0;
  assert.equal(verifyControlReceipt(out, changedInput), false);
});
test('in-process caller mutation cannot replace frozen request after dispatch', async () => {
  const input = structuredClone(named[0].input);
  const promise = run(input);
  input.rows[0].candidate = null;
  input.reference.rows[0].truth = 0;
  const out = await promise;
  assert.equal(out.decision, 'PASS');
  assert.equal(verifyControlReceipt(out, input), false);
  assert.equal(verifyControlReceipt(out, named[0].input), true);
});
