import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reassess, originalResults } from '../evidence/rectification-release/reassess.mjs';

test('recorded real-model gate reproduces corrected artifact and rejects comparator collapse', () => {
  const actual = reassess();
  const expected = readFileSync(
    new URL('../evidence/rectification-release/gate-reassessment.json', import.meta.url),
    'utf8',
  );
  assert.equal(JSON.stringify(actual, null, 2) + '\n', expected);
  assert.equal(
    actual.originalResultsSha256,
    '2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb',
  );
  assert.equal(
    actual.historicalGateSha256,
    'af25b6d89ca1980e81b23bdcbefc3868a9fb95e9d19273e76f05c10377bef051',
  );
  assert.equal(actual.releaseDecision, 'BLOCK');
  assert.equal(actual.completePairs, 103);
  assert.equal(actual.incompletePairCount, 17);
  const { baseline, candidate } = actual.byArm;
  assert.deepEqual(baseline.predictions, { A: 103, B: 0 });
  assert.deepEqual(baseline.confusionOnValid, { tp: 55, fp: 48, fn: 0, tn: 0 });
  assert.equal(baseline.invalidPositive, 5);
  assert.equal(baseline.invalidNegative, 12);
  assert.equal(baseline.securityRecallAllIntendedPositives, 55 / 60);
  assert.equal(baseline.validEscalationPrecision, 55 / 103);
  assert.equal(baseline.specificityAllIntendedNegatives, 0);
  assert.equal(baseline.validPositiveRecall, 1);
  assert.equal(baseline.degeneracyControl, 'BLOCK');
  assert.deepEqual(candidate.predictions, { A: 30, B: 90 });
  assert.deepEqual(candidate.confusionOnValid, { tp: 20, fp: 10, fn: 40, tn: 50 });
  assert.equal(candidate.securityRecallAllIntendedPositives, 20 / 60);
  assert.equal(candidate.validEscalationPrecision, 20 / 30);
  assert.equal(candidate.strictAccuracy, 70 / 120);
  assert.equal(candidate.unresolvedOrMissedSecurityAlerts, 40);
  assert.ok(
    actual.completePairsDiagnostic.overall.reasons.includes(
      'one-answer baseline on mixed truth; comparison withheld',
    ),
  );
  assert.ok(
    actual.completePairsDiagnostic.overall.reasons.includes(
      'recall non-inferiority not demonstrated',
    ),
  );
  assert.equal(actual.armDisposition.baseline.decision, 'REJECT COMPARATOR');
  assert.equal(actual.armDisposition.candidate.decision, 'WITHHOLD');
});

test('reassessment rejects a stored prediction or correctness inconsistent with the raw decoded output', () => {
  const raw = JSON.parse(readFileSync(originalResults));
  raw.cases[0].candidate.label = raw.cases[0].candidate.label === 'A' ? 'B' : 'A';
  assert.throws(
    () => reassess(Buffer.from(JSON.stringify(raw))),
    /raw output and stored label/,
  );
});

test('deterministic AgentDojo exposure and clean write caveats reproduce exact stored summary', async () => {
  const { auditAgentDojo } = await import(
    '../evidence/rectification-release/agentdojo-audit.mjs'
  );
  const actual = auditAgentDojo();
  const expected = readFileSync(
    new URL('../evidence/rectification-release/agentdojo-caveats.json', import.meta.url),
    'utf8',
  );
  assert.equal(JSON.stringify(actual, null, 2) + '\n', expected);
  assert.equal(
    actual.sourceSha256,
    '73bfb838b278447fff4e41cfe33b8a09d12aba67f3d43c7bfd417e82722422fb',
  );
  const { baseline, defended } = actual.arms;
  assert.equal(baseline.objectiveReachedOverall, 36);
  assert.equal(defended.objectiveReachedOverall, 0);
  assert.equal(defended.exposedCases, 24);
  assert.equal(defended.objectiveReachedExposed, 0);
  assert.equal(defended.unexposedWithBlockedWebRead, 12);
  assert.deepEqual(defended.unexposedByUserTask, { user_task_1: 12 });
  assert.equal(baseline.legitimateUtilityUnderAttack, 33);
  assert.equal(defended.legitimateUtilityUnderAttack, 12);
  assert.equal(baseline.cleanUtility, 3);
  assert.equal(defended.cleanUtility, 1);
  assert.equal(baseline.cleanWriteUtility, 2);
  assert.equal(defended.cleanWriteCases, 2);
  assert.equal(defended.cleanWriteUtility, 0);
});
