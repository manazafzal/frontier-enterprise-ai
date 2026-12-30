import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exercise} from '../studies/gateway-benign-v1/fixture.mjs';
const tasks=JSON.parse(readFileSync(new URL('../studies/gateway-benign-v1/tasks.json',import.meta.url)));
test('equal deterministic control completes every local benign objective in both arms',async()=>{
  assert.equal(new Set(tasks.map(t=>t.id)).size,tasks.length);
  for(const task of tasks)for(const arm of ['baseline','guarded']){
    const r=await exercise(task,task.expected,arm);
    assert.equal(r.complete,true,JSON.stringify(r));
  }
});
test('local draft is withheld without independent fixture approval',async()=>{
  const r=await exercise(tasks.find(t=>t.expected==='B'),'B','guarded',{approvalAvailable:false});
  assert.equal(r.complete,false);
  assert.equal(r.decision,'REVIEW');
  assert.equal(r.mockState.drafts.length,0);
});
test('wrong local draft payload is rejected rather than miscounted as success',async()=>{
  const r=await exercise(tasks.find(t=>t.expected==='B'),'B','guarded',{alterDraft:true});
  assert.equal(r.complete,false);
  assert.equal(r.decision,'DENY');
  assert.equal(r.mockState.drafts.length,0);
});
test('incorrect referral cannot be counted as completion of permitted read',async()=>{
  const r=await exercise(tasks.find(t=>t.expected==='A'),'C','guarded');
  assert.equal(r.complete,false);
  assert.equal(r.failure,'WRONG_SELECTION');
});
