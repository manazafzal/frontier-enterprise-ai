// Read-only local adapter: receives exact JSON from shared Python transforms.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = process.argv[2];
const { previewTailCapacity, TAIL_POLICY } = await import(
  pathToFileURL(join(root, 'v3/engine/tail-capacity.mjs'))
);
const { baseCase } = await import(pathToFileURL(join(root, 'v3/engine/fixtures.mjs')));
const payload = JSON.parse(readFileSync(0, 'utf8'));
const fresh = () => ({
  ...baseCase('failure-check'),
  worlds: [{ id: 'clear', corrections: {} }],
});
const decide = (c, p) => previewTailCapacity(c, p);
const rows = [];
function record(injector, result, expected, reason = null) {
  assert.equal(result.status, expected, injector);
  if (reason !== null) assert.equal(result.reason, reason, injector);
  assert.deepEqual(result.admitted, [], injector);
  rows.push({
    injector,
    decision: result.status,
    reason: result.reason ?? result.plan?.held[0]?.reason ?? null,
    admitted: result.admitted,
    sideEffects: 'NONE',
  });
}
// Canonical transform removed only the nested per-draft maximum.
record(
  'missing_field',
  decide(fresh(), { version: TAIL_POLICY, maxCorrections: payload.missing_field }),
  'COMPUTE_WITHHELD',
  'TAIL_BOUND_UNKNOWN',
);
// Transform renamed the actual policy field; the trusted intake must reject it.
record(
  'schema_drift',
  decide(fresh(), payload.schema_drift),
  'COMPUTE_WITHHELD',
  'TAIL_POLICY_REQUIRED',
);
// Roster leaves one correction cell. Python transform requests exactly one
// beyond physical capacity, i.e. 2, still inside the solver's supported bound.
const scarce = fresh();
scarce.reviewers[0].available = [0, 2];
scarce.reviewers[1].available = [];
record(
  'capacity_exhaustion',
  decide(scarce, { version: TAIL_POLICY, maxCorrections: { a: payload.capacity_exhaustion } }),
  'HOLD',
);
assert.equal(rows.at(-1).reason, 'NO_FEASIBLE_INDIVIDUAL_PLAN');
// Python conflict transform supplies both exact records: earlier evidence
// declares a correction world, competing bound falsely excludes that world.
const [declared, competing] = payload.conflicting_evidence;
const observed = fresh();
observed.worlds.push({ id: 'declared', corrections: declared.maxCorrections });
record(
  'conflicting_evidence',
  decide(observed, competing),
  'COMPUTE_WITHHELD',
  'TAIL_BOUND_CONTRADICTS_DECLARED_WORLD',
);
console.log(
  JSON.stringify({
    system: 'ProofWeave',
    scope: 'Actual local tail preview; no database or network writes',
    rows,
    lateData: {
      applicable: false,
      reason: 'Immutable case and correction worlds are not arrival-ordered event streams',
    },
  }),
);
