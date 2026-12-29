import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMetric, parseRequestObject } from '../web/metric-format.mjs';

test('only typed proportions and percentage-point deltas use percentages', () => {
  assert.equal(formatMetric('evaldiff', 'baselineAccuracy', 0.9), '90%');
  assert.equal(formatMetric('evaldiff', 'candidateAccuracy', 0.915), '91.5%');
  assert.equal(formatMetric('evaldiff', 'pairedDelta', 0.015), '+1.5 pp');
  assert.equal(formatMetric('evaldiff', 'recallDelta', -0.2), '-20 pp');
  assert.equal(formatMetric('evaldiff', 'recallDelta', null), '—');
  assert.equal(formatMetric('gridshift-live', 'coverage', 0.995), '99.5%');
  assert.equal(formatMetric('chronicle-v2', 'coverage', 0.5), '50%');
});

test('costs, counts, p-values, ratio measures, and scores retain original units', () => {
  assert.equal(formatMetric('evaldiff', 'pairs', 800), '800');
  assert.equal(formatMetric('evaldiff', 'baselineLoss', 0.1), '0.1');
  assert.equal(formatMetric('evaldiff', 'candidateLoss', 0.535), '0.535');
  assert.equal(formatMetric('evaldiff', 'mcnemarExactP', 0.000001), '1.0000e-6');
  assert.equal(formatMetric('adversesignal', 'ror', 0.915), '0.915');
  assert.equal(formatMetric('chronicle-v2', 'rrf', 0.03278), '0.03278');
  assert.equal(formatMetric('patchproof', 'cvss', 9.8), '9.8');
  assert.equal(formatMetric('ledgertrace', 'hashChainVerified', true), 'Yes');
});

test('advanced JSON requires an object and refuses invalid input before dispatch', () => {
  assert.deepEqual(parseRequestObject('{"demoRole":"public"}'), { demoRole: 'public' });
  for (const bad of ['{', 'null', '[]', '1', 'true', '"not an object"']) {
    assert.throws(() => parseRequestObject(bad));
  }
});
