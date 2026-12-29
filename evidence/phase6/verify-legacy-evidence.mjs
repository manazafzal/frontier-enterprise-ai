// Verify the preserved historical website benchmark and Lease Evidence fixtures.
// Provide the reconstructed local website candidate directory as argv[2].
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = resolve(process.argv[2] ?? '.');
const read = (relative) => readFileSync(resolve(root, relative), 'utf8');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const benchmark = read('demos/chronicle-public/results.js');
const digest = hash(benchmark);
assert.equal(digest, '4e113ae2472ee53143beedb5315e2e4ec57c8bf2a91563b2b8c67ddbb5d328ee');
const data = JSON.parse(benchmark.replace(/^window.PUBLIC_RAG=/, '').replace(/;\s*$/, ''));
const methods = {};
for (const [name, m] of Object.entries(data.methods)) {
  const correct = m.rows.filter((r) => r.judgment.correct).length;
  const failures = m.rows.filter((r) => !r.judgment.correct).map((r) => r.id);
  assert.equal(m.rows.length, 54);
  assert.equal(correct, 40);
  assert.equal(failures.length, 14);
  methods[name] = { cases: m.rows.length, correct, failureIds: failures };
}
const leaseFixtureText = read('demos/lease-evidence/fixtures.js');
const leaseCheckText = read('demos/lease-evidence/checker.mjs');
assert.equal(hash(leaseFixtureText), 'd6810447e7af1c2c8a30eb416cceeefc1889554935d9dd6a554e43804df0378a');
assert.equal(hash(leaseCheckText), '20f84ca96004e34f1d1a8293bb054fd103a043ce9aa9867b94c7be7c120d4bad');
const context = { window: {} };
vm.runInNewContext(leaseFixtureText, context);
const { check } = await import(pathToFileURL(resolve(root, 'demos/lease-evidence/checker.mjs')));
let n = 0, passed = 0;
for (const s of context.window.LEASE_FIXTURES.scenarios) {
  for (const c of s.claims) {
    n++;
    assert.equal(check(s, c.text).status, c.expected);
    passed++;
  }
}
assert.equal(n, 23);
console.log(JSON.stringify({
  status: 'PASS', historicalChronicle: { sha256: digest, pages: data.corpus.parsed_pages, methods },
  leaseEvidence: { n, passed, fixtureSha256: hash(leaseFixtureText), checkerSha256: hash(leaseCheckText) },
  scope: 'Historical BM25/LSA results preserved exactly. Not a BGE-M3 benchmark or a legal determination.',
}, null, 2));
