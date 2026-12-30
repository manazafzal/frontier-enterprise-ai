import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preflight, bind } from '../apps/design-v1.mjs';
const spec = JSON.parse(
  readFileSync(
    new URL('../evidence/fresh-release-gate-repeat/preregistration.json', import.meta.url),
  ),
);
test('preflight distinguishes impossibility from an unsearched size', () => {
  const report = preflight({ standard: [60, 60], priority: [60, 60] }, spec);
  console.log(report);
  assert.equal(report.status, 'DESIGN_INFEASIBLE');
  assert.equal(report.qualified, 21);
  assert.equal(report.tables, 1960);
  assert.ok(Math.abs(report.best.upper - 0.638857744) < 1e-8);
  assert.equal(preflight({ standard: [400, 400], priority: [400, 400] }, spec).status, 'UNKNOWN');
  assert.equal(preflight({ standard: [60, 60] }, spec).status, 'DESIGN_ERROR');
  assert.equal(
    preflight({ standard: [0, 120], priority: [60, 60] }, spec).status,
    'INSUFFICIENT_DATA',
  );
  assert.equal(
    preflight({ standard: [40, 40], priority: [20, 20] }, spec).status,
    'DESIGN_INFEASIBLE',
  );
});
test('strict row binding retains abstentions', () => {
  const a = { id: 'a', slice: 'standard', truth: 1, baseline: null, candidate: 1 },
    b = { ...a, id: 'b' };
  assert.equal(bind([a, b], [b, a])[1].baseline, null);
  for (const bad of [
    [a],
    [a, a],
    [a, { ...b, id: 'c' }],
    [a, { ...b, slice: 'priority' }],
    [a, { ...b, truth: 0 }],
  ])
    assert.throws(() => bind([a, b], bad));
});
