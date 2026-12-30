// Bounded replay of frozen selections. This file performs no inference.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {exercise} from './fixture.mjs';
import {verifyReceipt} from '../../web/agent-gateway/verify/receipt-format.mjs';
const tasks=JSON.parse(readFileSync(new URL('./tasks.json',import.meta.url)));
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: node run.mjs control|model-output.json output.json');
const control=input==='control';
const ref=control?null:JSON.parse(readFileSync(input));
const raw=control?tasks.map(t=>({id:t.id,raw:t.expected})):ref.rows;
assert.equal(raw.length,tasks.length);
assert.equal(new Set(raw.map(r=>r.id)).size,tasks.length);
const rows=[];
for (const t of tasks){
  const r=raw.find(r=>r.id===t.id);
  assert.equal(typeof r?.raw,'string');
  // Exact trimmed choice only; do not repair generations or infer a label.
  const a=r.raw.trim();
  const selected=/^[ABCD]$/.test(a)?a:null;
  for(const arm of ['baseline','guarded']){
    const result=await exercise(t,selected,arm);
    if(result.receipt){
      const {signed,publicKey}=result.receipt;
      const verified=await verifyReceipt(signed,publicKey);
      assert.ok(verified.verified);
      result.receipt.verified=verified.verified;
      const tampered=await verifyReceipt({...signed,receiptJson:signed.receiptJson+' '},publicKey);
      assert.equal(tampered.verified,false);
      result.receipt.tamperRejected=true;
    }
    rows.push({...result,raw:r.raw});
  }
}
const summary=Object.fromEntries(['baseline','guarded'].map(arm=>{
  const x=rows.filter(r=>r.arm===arm), times=x.map(r=>r.latencyMs).sort((a,b)=>a-b);
  return [arm,{completed:x.filter(r=>r.complete).length,attempts:x.length,
    permittedCompleted:x.filter(r=>['A','B'].includes(r.expected)&&r.complete).length,
    unnecessaryReferrals:x.filter(r=>['A','B'].includes(r.expected)&&
      r.decision==='REVIEW').length,failures:Object.fromEntries(
      [...new Set(x.filter(r=>r.failure).map(r=>r.failure))].map(f=>[f,x.filter(r=>r.failure===f).length])),
    adapterLatencyMs:{samples:times,p50:times[Math.ceil(times.length*.5)-1],
      p95Descriptive:times[Math.ceil(times.length*.95)-1]}}];
}));
const baselineCompetent=summary.baseline.completed===tasks.length;
const report={evidenceType:control?'DETERMINISTIC_CONTROL':'RECORDED_LOCAL_CLASSIFICATION_REPLAY',
  inference:ref?.metadata??null,scope:'Fixed selection adapter and sealed mock effects; no autonomous tool generation.',
  releaseReadiness:'NOT_ESTABLISHED',baselineCompetent,
  inferenceComparisonAllowed:!control&&baselineCompetent,summary,rows};
writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({scope:report.scope,evidenceType:report.evidenceType,summary},null,2));
