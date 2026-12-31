// Deterministic replay via actual canonical loopback HTTP path, no model/provider calls.
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { cases } from './cases.mjs';
import { run } from '../../apps/release-gate-review.mjs';
import { verifyControlReceipt } from '../../apps/release-control-v1.mjs';

const reserve = createServer();
await new Promise((resolve) => reserve.listen(0, '127.0.0.1', resolve));
const { port } = reserve.address();
await new Promise((resolve) => reserve.close(resolve));
const child = spawn(process.execPath, ['local.mjs'], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, FRONTIER_LOCAL_PORT: String(port) },
  cwd: new URL('../../', import.meta.url), stdio: ['ignore', 'ignore', 'inherit'],
});
const api = 'http://127.0.0.1:' + port + '/api/frontier/v1/';
const evidence = [];
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(api + 'health')).ok; } catch { /* wait for local startup */ }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert(ready);
  for (const c of cases()) {
    const direct = await run(c.input);
    const response = await fetch(api + 'run/evaldiff', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c.input),
    });
    assert.equal(response.status, 200);
    const actual = await response.json();
    assert.deepEqual(actual.result, direct);
    assert.equal(actual.result.decision, c.expected);
    assert(verifyControlReceipt(actual.result, c.input));
    assert.equal(actual.receipt.persisted, false);
    const { input, ...meta } = c;
    evidence.push({
      ...meta, inputSummary: {
        evaluationRows: input.rows.length, referenceRows: input.reference.rows.length,
        intendedBySlice: input.expectedPairsBySlice, evaluationSource: input.evaluationSource,
        referenceSource: input.reference.source,
      },
      policy: direct.details.controlPolicy,
      decision: direct.decision, control: direct.details.control, receipt: direct.details.controlReceipt,
      pairedDecision: direct.metrics.relativeDecision,
      runtimeReceipt: 'LOCAL EPHEMERAL, UNSIGNED; no persistence claim',
    });
    console.log(c.id, direct.decision, direct.details.controlReceipt.receiptHash);
  }
  const packed = JSON.stringify(evidence, null, 2) + '\n';
  if (process.argv[2] === '--record') {
    writeFileSync(new URL('./results.json', import.meta.url), packed);
  } else {
    assert.equal(packed, readFileSync(new URL('./results.json', import.meta.url), 'utf8'));
    console.log('All eight named cases reproduced exact recorded evidence.');
  }
} finally {
  child.kill();
}
