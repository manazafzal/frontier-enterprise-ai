import test from 'node:test';
import assert from 'node:assert/strict';
import {
  run,
  normalize,
  queries,
  countsToTable,
  analyzeTable,
  decide,
} from '../apps/adversesignal.mjs';
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
test('published formula hand-calculated 2x2 table', () => {
  const r = analyzeTable({ a: 200, b: 800, c: 1000, d: 9000 });
  near(r.prr, 2);
  near(r.ror, 2.25);
  near(r.ror95[0], 1.9017439759635952);
  near(r.prr95[0], 1.743596094793781);
  assert.equal(r.signal, true);
});
test('no signal equal proportions', () => {
  const r = analyzeTable({ a: 100, b: 900, c: 100, d: 900 });
  near(r.ror, 1);
  near(r.prr, 1);
  assert.equal(r.signal, false);
  assert.equal(decide(r, [r, r]).decision, 'NO_THRESHOLD_MET');
});
test('zero cells abstained without pseudocount', () => {
  const r = analyzeTable({ a: 0, b: 100, c: 10, d: 100 });
  assert.equal(r.ror, null);
  assert.equal(r.quality, 'ZERO_CELL');
  assert.equal(decide(r, []).decision, 'REVIEW');
});
test('sparse cells guard against strong but unreliable association', () => {
  const r = analyzeTable({ a: 3, b: 9, c: 5, d: 1000 });
  assert.equal(r.quality, 'SPARSE');
  assert.ok(r.prr > 2);
  assert.equal(r.signal, false);
});
test('all four marginals produce exactly one exclusive table', () =>
  assert.deepEqual(countsToTable({ total: 1000, drug: 200, event: 300, both: 50 }), {
    a: 50,
    b: 150,
    c: 250,
    d: 550,
  }));
test('reject impossible total and noninteger values', () => {
  assert.throws(() => countsToTable({ total: 100, drug: 100, event: 100, both: 0 }));
  assert.throws(() => countsToTable({ total: 4.5, drug: 1, event: 1, both: 1 }));
  assert.throws(() => analyzeTable({ a: -1, b: 1, c: 1, d: 1 }));
});
test('reject query injection and invalid dates', () => {
  for (const drug of ['ASPIRIN" OR *:*', 'A\\B', 'x&limit=1', '<script>'])
    assert.throws(() => normalize({ drug }));
  assert.throws(() => normalize({ start: '20240230' }));
  assert.throws(() => normalize({ start: '20220101' }));
  assert.throws(() => normalize({ end: '20230101' }));
});
test('construct only fixed FDA exact query and bounded count', () => {
  const u = new URL(
    queries(normalize({ drug: 'acetaminophen', reaction: 'Liver injury' }), '1').both,
  );
  assert.equal(u.origin, 'https://api.fda.gov');
  assert.equal(u.pathname, '/drug/event.json');
  assert.equal(u.searchParams.get('count'), 'receivedate');
  assert.equal(
    u.searchParams.get('search'),
    'receivedate:[20240101 TO 20241231] AND patient.patientsex:1 AND ' +
      'patient.drug.openfda.generic_name.exact:"ACETAMINOPHEN" AND ' +
      'patient.reaction.reactionmeddrapt.exact:"LIVER INJURY"',
  );
});
test('signal in a slice requires review even when pooled null', () => {
  const a = analyzeTable({ a: 50, b: 950, c: 50, d: 950 });
  const b = analyzeTable({ a: 200, b: 800, c: 1000, d: 9000 });
  assert.equal(decide(a, [b, a]).decision, 'REVIEW');
});
test('directional reversal veto', () => {
  const a = analyzeTable({ a: 100, b: 100, c: 100, d: 900 });
  const b = analyzeTable({ a: 100, b: 900, c: 100, d: 100 });
  assert.equal(decide(a, [b]).reverse, true);
});
test('fixture honest provenance and complete strata', async () => {
  const r = await run({ mode: 'fixture' });
  assert.equal(r.metrics.reports, 11000);
  assert.equal(r.details.slices.length, 3);
  assert.ok(r.details.sourceEvidence.every((e) => e.status === 'BUNDLED FIXTURE'));
  assert.equal(r.details.sourceVersion, null);
  assert.equal(
    r.details.slices.reduce((sum, s) => sum + s.total, 0),
    r.metrics.reports,
  );
});
test('fixture cannot be presented for arbitrary drugs', async () => {
  const r = await run({ mode: 'fixture', drug: 'WARFARIN' });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.ror, undefined);
});
function mock({
  versionChange = false,
  partitionError = false,
  badBucket = false,
  fail = false,
} = {}) {
  let i = 0;
  const counts = [11000, 1000, 1200, 200, 5000, 500, 540, 90, 5400, 450, 600, 100];
  return async (src, url, options) => {
    assert.equal(src, 'openfda');
    assert.equal(options.ttlSeconds, 86400);
    if (fail) throw Error('Rate limit');
    let n = counts[i];
    if (partitionError && i === 4) n = 12000;
    const response = {
      data: {
        meta: { last_updated: versionChange && i === 11 ? '2026-12-02' : '2026-12-01' },
        results:
          badBucket && i === 0
            ? [
                { time: '2024-01-01', count: n },
                { time: '2024-01-01', count: 1 },
              ]
            : [{ time: '2024-01-01', count: n }],
      },
      provenance: { status: 'MOCKED_API', url, ignoredSecret: 'private' },
    };
    i++;
    return response;
  };
}
test('12 aggregate calls, single data version, matching expected metrics and partition', async () => {
  const r = await run({}, { fetchJson: mock() });
  assert.equal(r.metrics.reports, 11000);
  assert.equal(r.metrics.ror, 2.25);
  assert.equal(r.details.sourceEvidence.length, 12);
  assert.ok(
    r.details.sourceEvidence.every(
      (e) => e.provenance.status === 'MOCKED_API' && !e.provenance.ignoredSecret,
    ),
  );
  assert.equal(r.details.sourceVersion, '2026-12-01');
});
test('mixed upstream version withholds all ratios', async () => {
  const r = await run({}, { fetchJson: mock({ versionChange: true }) });
  assert.equal(r.decision, 'REVIEW');
  assert.match(r.summary, /version/);
  assert.equal(r.metrics.ror, undefined);
});
test('partition errors withhold ratios', async () => {
  const r = await run({}, { fetchJson: mock({ partitionError: true }) });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.ror, undefined);
});
test('malformed duplicate day buckets rejected', async () => {
  const r = await run({}, { fetchJson: mock({ badBucket: true }) });
  assert.match(r.summary, /duplicate/);
  assert.equal(r.metrics.ror, undefined);
});
test('failure not disguised as live or fixture', async () => {
  const r = await run({}, { fetchJson: mock({ fail: true }) });
  assert.equal(r.details.upstreamAvailable, false);
  assert.deepEqual(r.details.sourceEvidence, []);
  assert.equal(r.metrics.ror, undefined);
});
test('missing adapter withheld', async () => {
  const r = await run({});
  assert.match(r.summary, /not configured/);
  assert.equal(r.decision, 'REVIEW');
});
