// Evaluate the frozen independent partition with the existing control policy.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { canonical } from '../../server-core.mjs';
import { run } from '../../apps/release-gate-review.mjs';
import { verifyControlReceipt } from '../../apps/release-control-v1.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = (o) => sha(canonical(o));
const evidenceUrl = new URL('predictions.json.gz', import.meta.url);
const raw = process.argv[2] && process.argv[2] !== '--record' ?
  readFileSync(process.argv[2]) : gunzipSync(readFileSync(evidenceUrl));
const artifact = JSON.parse(raw);
const protocol = readFileSync(new URL('protocol.json', import.meta.url));
assert.equal(artifact.protocolSha256, sha(protocol));
assert.equal(artifact.archiveSha256,
  '1587ea43e58e82b14ff1f5425c88e17f8496bfcdb67a583dbff9eefaf9963ce3');
const { train, calibration } = artifact.partition;
const test = artifact.test;
const slices = JSON.parse(protocol).slices;
const allRows = [...train, ...calibration, ...test];
assert.equal(allRows.length, artifact.grouping.retainedRepresentatives);
assert.equal(new Set(allRows.map(r => r.clusterSha256)).size, allRows.length);
assert.equal(new Set(allRows.map(r => r.id)).size, allRows.length);
const requiredPairs = Object.fromEntries(slices.map(s => [s, test.filter(r=>r.slice===s).length]));
const reference = [...train, ...calibration].map(({id, slice, truth}) => ({id, slice, truth}));
const rows = test.map(({id,slice,truth,baseline,candidate}) => ({id,slice,truth,baseline,candidate}));
assert.deepEqual(reference.map(r=>r.id),artifact.referencePartition);
const input = {
  mode: 'controlled', policyVersion: 'release-control/v1',
  decisionAt: '2026-12-31T17:17:00.000Z', requiredSlices: slices,
  expectedPairsBySlice: requiredPairs, rows,
  evaluationSource: {name:'UCI SMS Spam Collection frozen grouped test partition',sha256:digest(rows)},
  reference:{source:{name:'UCI SMS Spam Collection frozen grouped training/calibration partition',
    sha256:digest(reference)},rows:reference},
};
const direct = await run(input);
assert(verifyControlReceipt(direct,input));
assert.equal(direct.decision,'BLOCK');
assert(direct.details.control.reasonCodes.includes('ABSOLUTE_CONTROL_FAILED'));
for (const group of direct.details.control.subgroup) {
  const selected=rows.filter(r=>group.slice==='Overall'||r.slice===group.slice);
  for (const arm of ['baseline','candidate']) {
    const c=group[arm].confusion;
    assert.equal(c.tp,selected.filter(r=>r.truth===1&&r[arm]===1).length);
    assert.equal(c.tn,selected.filter(r=>r.truth===0&&r[arm]===0).length);
    assert.equal(c.fn,selected.filter(r=>r.truth===1&&r[arm]===0).length);
    assert.equal(c.fp,selected.filter(r=>r.truth===0&&r[arm]===1).length);
  }
}
const reserve=createServer();
await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
const {port}=reserve.address();
await new Promise(resolve=>reserve.close(resolve));
const child=spawn(process.execPath,['local.mjs'],{cwd:new URL('../../',import.meta.url),
  env:{PATH:process.env.PATH,HOME:process.env.HOME,FRONTIER_LOCAL_PORT:String(port)},
  stdio:['ignore','ignore','inherit']});
try {
  const root='http://127.0.0.1:'+port+'/api/frontier/v1/';
  let ready=false;
  for(let i=0;i<100;i++) {
    try { ready=(await fetch(root+'health')).ok; } catch { /* wait for readiness */ }
    if(ready)break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert(ready);
  const response=await fetch(root+'run/evaldiff',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify(input)});
  assert.equal(response.status,200);
  const payload=await response.json();
  assert.deepEqual(payload.result,direct);
  assert.equal(payload.receipt.persisted,false);
} finally { child.kill(); }
const summary={sourceArtifactSha256:sha(raw),decision:direct.decision,
  control:direct.details.control,policy:direct.details.controlPolicy,
  pairedDecision:direct.metrics.relativeDecision,receipt:direct.details.controlReceipt,
  loopbackReproduced:true};
const packed=JSON.stringify(summary,null,2)+'\n';
const target=new URL('assessment.json',import.meta.url);
if(process.argv.includes('--record'))writeFileSync(target,packed);
else assert.equal(packed,readFileSync(target,'utf8'));
console.log('Release Gate',direct.decision,direct.details.control.reasonCodes);
console.log('Receipt',direct.details.controlReceipt.receiptHash);
