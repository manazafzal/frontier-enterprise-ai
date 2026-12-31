import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const base = new URL('../studies/alert-triage/', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file, base)));
test('the ordinary gate stays blocked even when one batch catches every labelled alert', () => {
  const report = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('review.mjs', base))]));
  assert.deepEqual(report, read('assessment.json'));
  assert.equal(report.pairedDevelopmentDecision, 'BLOCK');
  assert.equal(report.repeat.locked.caught, 120);
  assert.equal(report.repeat.locked.falseAlarms, 7);
  assert.equal(report.repeat.zeroErrorsObserved, false);
  assert.equal(report.pooledHistory.locked.caught, 179);
  assert.equal(report.pooledHistory.hindsightFullRecall.falseAlarms, 12);
});
test('both partitions keep their provenance and share a single decision threshold', () => {
  const a = read('result.json');
  const b = read('replay.json');
  assert.deepEqual(a.chosen, b.chosen);
  const all = [...b.original.rows, ...b.repeat.rows];
  assert.ok(all.every(({id}, i) => id === 'h'+i));
  assert.equal(all.length, 360);
  assert.equal(new Set([...a.rows, ...all].map(r => r.id)).size, 420);
  assert.ok(a.trials.every(t => t.calibration.missed === 0));
  assert.equal(a.chosen.calibration.false_alarms, Math.min(...a.trials.map(t => t.calibration.false_alarms)));
});
