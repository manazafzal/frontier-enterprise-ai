// Local HTTP review of actual public-dataset recorded predictions, no provider calls.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
function banking(file, expectedSha, expectedN, expectedCounts) {
  const bytes = readFileSync(file);
  assert.equal(sha(bytes), expectedSha);
  const d = JSON.parse(bytes);
  const label = (val) => (val === 'A' ? 1 : val === 'B' ? 0 : null);
  const rows = d.cases.map((c) => ({
    id: c.id,
    slice: c.slice,
    truth: label(c.expected),
    baseline: label(c.baseline.label),
    candidate: label(c.candidate.label),
  }));
  assert.equal(rows.length, expectedN);
  assert.equal(new Set(rows.map((r) => r.id)).size, expectedN);
  const counts = { standard: 0, priority: 0 };
  for (const r of rows) counts[r.slice]++;
  return {
    source: file,
    sourceSha256: expectedSha,
    request: { mode: 'paired', expectedPairsBySlice: counts, rows },
    expectedCounts,
    historical: true,
    dataset: 'Banking77; authored binary rubric, recorded offline model results only',
  };
}
const a = banking(
  'evidence/phase4/model-benchmark/results.json',
  '2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb',
  120,
  { baseline: [55, 55, 60], candidate: [70, 20, 60] },
);
const b = banking(
  'evidence/fresh-release-gate-repeat/repeat-results.json',
  'ae447b1d3dd25b8b431d1e833d8d2c4f9bcec93aaf8dc479882f8af27491bc6a',
  240,
  { baseline: [111, 111, 120], candidate: [155, 42, 120] },
);
assert.equal(new Set([...a.request.rows, ...b.request.rows].map((r) => r.id)).size, 360);
const ocrBytes = readFileSync(process.argv[2]);
const ocr = JSON.parse(ocrBytes);
const c = {
  source: 'UCI Optical Recognition of Handwritten Digits',
  sourceSha256: ocr.sourceSha256,
  artifactSha256: sha(ocrBytes),
  request: ocr.request,
  historical: false,
  dataset:
    'New local classifier comparison, original UCI writer-separated train/test split; ' +
    'public benchmark, not prospective field test',
};
const portServer = createServer();
await new Promise((ok) => portServer.listen(0, '127.0.0.1', ok));
const { port } = portServer.address();
await new Promise((ok) => portServer.close(ok));
const child = spawn(process.execPath, ['local.mjs'], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, FRONTIER_LOCAL_PORT: String(port) },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let ready = false;
const base = 'http://127.0.0.1:' + port + '/api/frontier/v1/';
const evidence = [];
try {
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch(base + 'health')).ok;
    } catch {
      /* start */
    }
    if (ready) break;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert(ready);
  for (const item of [a, b, c]) {
    const response = await fetch(base + 'run/evaldiff', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(item.request),
    });
    assert.equal(response.status, 200);
    const result = (await response.json()).result;
    assert.equal(result.metrics.intendedPairs, item.request.rows.length);
    const totals = {};
    for (const role of ['baseline', 'candidate']) {
      const rows = item.request.rows;
      let correct = 0,
        recall = 0,
        positive = 0,
        invalid = 0;
      for (const r of rows) {
        correct += Number(r[role] === r.truth);
        positive += Number(r.truth === 1);
        recall += Number(r.truth === 1 && r[role] === 1);
        invalid += Number(r[role] === null);
      }
      if (item.expectedCounts)
        assert.deepEqual([correct, recall, positive], item.expectedCounts[role]);
      let gotCorrect = 0,
        gotRecall = 0,
        gotPos = 0,
        gotInvalid = 0;
      for (const group of result.details.absoluteBySlice) {
        const f = group[role].confusion;
        gotCorrect += f.tp + f.tn;
        gotRecall += f.tp;
        gotPos += f.tp + f.fn + f.invalidPositive;
        gotInvalid += f.invalidPositive + f.invalidNegative;
      }
      assert.deepEqual(
        [gotCorrect, gotRecall, gotPos, gotInvalid],
        [correct, recall, positive, invalid],
      );
      totals[role] = { correct, accuracy: correct / rows.length, recall, positive, invalid };
    }
    if (item.historical) {
      assert.equal(result.decision, 'BLOCK');
      assert.equal(result.metrics.relativeDecision, 'DIAGNOSTIC ONLY');
      assert(!Object.hasOwn(result.metrics, 'baselineAccuracy'));
    }
    const { request, ...meta } = item;
    evidence.push({
      ...meta,
      totalRows: request.rows.length,
      requestSha256: sha(JSON.stringify(request)),
      totals,
      result: {
        decision: result.decision,
        summary: result.summary,
        metrics: result.metrics,
        details: result.details,
      },
    });
  }
} finally {
  child.kill();
}
writeFileSync(process.argv[3], JSON.stringify(evidence, null, 2) + '\n');
for (const e of evidence)
  console.log(e.source, e.totalRows, e.result.decision, JSON.stringify(e.totals));
