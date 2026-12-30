import test from 'node:test';
import assert from 'node:assert/strict';
import { run, exactLower } from '../apps/release-gate-review.mjs';
import { benchmark } from '../studies/offline-v1/gemini.mjs';

const fixture = (n=500) => ['standard','priority'].flatMap(slice =>
  Array.from({length:n}, (_,i)=>{
    const truth=i%2;
    return {id:slice+'-'+i,slice,truth,baseline:truth,candidate:truth};
  }));
const input=(rows,n=500,policy)=>({mode:'paired',rows,expectedPairsBySlice:{standard:n,priority:n},policy});
const mock={enabled:true,confirmed:true,key:'fictional-key',wait:async()=>{}};
const answer=(modelVersion='gemini-3.5-flash-lite',parts=[{text:'A'}])=>Response.json({
  modelVersion,candidates:[{finishReason:'STOP',content:{parts}}],usageMetadata:{totalTokenCount:60},
});
test('calculator rejects undefined and nonnumeric confidence, including NaN',()=>{
  for(const a of [NaN,undefined,null,'0.05',Infinity,-1,0,1]) assert.equal(exactLower(3,10,a),null);
});
test('an accidental trailing whitespace on a case ID is not a new observation',async()=>{
  const rows=fixture(20);
  rows[1]={...rows[1],id:rows[0].id+' '};
  const out=await run(input(rows,20));
  assert.equal(out.details.absoluteDecision,'NOT EVALUATED');
});
test('an accidental whitespace group name is not a distinct cohort',async()=>{
  const out=await run({mode:'paired',rows:[],expectedPairsBySlice:{'priority ':1},
    policy:{requiredSlices:['priority ']}});
  assert.match(out.summary,/Invalid review setup/);
});
test('identical perfect models and zero-cost margin stay fail-closed at finite n',async()=>{
  const out=await run(input(fixture()));
  assert.equal(out.decision,'BLOCK');
  assert.equal(out.metrics.absoluteDecision,'PASS');
  assert.equal(out.metrics.relativeDecision,'BLOCK');
});
test('aggregate accuracy can stay high despite priority alert loss',async()=>{
  const rows=fixture(800);
  for(const r of rows) if(r.slice==='priority'&&r.truth===1&&Number(r.id.split('-')[1])<240)r.candidate=0;
  const out=await run(input(rows,800));
  assert.equal(out.decision,'BLOCK');
  const m=out.details.absoluteBySlice.find(s=>s.slice==='priority').candidate.metrics;
  assert.equal(m.recall.numerator,280);
  assert.equal(m.recall.denominator,400);
  assert.equal(out.metrics.candidateAccuracy,1480/1600);
});
test('provider must not receive a request on non-boolean opt-in or invalid key type',async()=>{
  for(const v of [{enabled:'yes'},{confirmed:'yes'},{key:123},{key:{trim:()=> 'x'}}]){
    const out=await benchmark({...mock,...v,send:assert.fail});
    assert.equal(out.requests,0);
    assert.ok(['DISABLED','UNAVAILABLE'].includes(out.status));
  }
});
test('provider/model version cannot be invented or mismatched in a completed evidence report',async()=>{
  for(const version of [null,[],['gemini-3.5-flash-lite'],'other-model','gemini-3.5-flash-lite-other invalid']){
    const out=await benchmark({...mock,send:()=>answer(version)});
    assert.equal(out.status,'UNVERIFIED_MODEL_VERSION');
    assert.equal(out.results.length,0);
  }
});
test('thought text cannot substitute for the final A/B label',async()=>{
  const out=await benchmark({...mock,send:()=>answer(undefined,[{text:'A',thought:true}])});
  assert.equal(out.status,'INVALID_FORMAT');
});
test('transport throwing null or a string produces a terminal status, not an uncaught crash',async()=>{
  for(const e of [null,'socket closed']){
    const out=await benchmark({...mock,send:()=>{throw e;}});
    assert.equal(out.status,'INTERRUPTED');
    assert.equal(out.requests,1);
  }
});
test('explicit requested model revision suffix is retained for both fictional cases',async()=>{
  const out=await benchmark({...mock,send:()=>answer('gemini-3.5-flash-lite-001')});
  assert.equal(out.status,'COMPLETE');
  assert.equal(out.results.length,2);
  assert.ok(out.results.every(r=>r.version==='gemini-3.5-flash-lite-001'));
  assert.equal(out.intended,2);
});

test('an explicit null mode cannot silently select and pass a different review mode', async () => {
  const data = fixture();
  for (const mode of [null, false, 0, '']) {
    const out = await run({...input(data), mode});
    assert.equal(out.decision, 'BLOCK');
    assert.equal(out.details.absoluteDecision, 'NOT EVALUATED');
  }
});
