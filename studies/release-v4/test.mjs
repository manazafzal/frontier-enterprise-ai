import {test} from 'node:test';
import assert from 'node:assert/strict';
import {preflight,disposition} from './preflight.mjs';
import {exactLower} from '../../apps/release-gate-review.mjs';
test('exact frozen ceiling and exhaustive proof shapes',()=>{
 assert.equal(preflight({priority:{positive:20,negative:60},standard:{positive:40,negative:0}}).decision,
 'DESIGN_INFEASIBLE');
 assert.equal(preflight({priority:{positive:60,negative:60},standard:{positive:60,negative:60}}).decision,
 'DESIGN_INFEASIBLE');
 assert.equal(preflight({priority:{positive:1000,negative:1000},standard:{positive:1000,negative:1000}}).decision,
 'UNKNOWN');
 assert.ok(Math.abs(exactLower(20,20,.05/12)-.7603077859533318)<1e-12);
 assert.equal(preflight({}).decision,'UNKNOWN');
});
test('duplicate, incomplete and unobserved required slice fail closed',async()=>{
 const row={id:'1',slice:'standard',truth:1,baseline:1,candidate:1};
 const input={mode:'paired',rows:[row,row],expectedPairsBySlice:{standard:1,priority:1}};
 assert.equal((await disposition(input)).result.decision,'BLOCK');
 input.rows=[row];assert.equal((await disposition(input)).result.decision,'BLOCK');
 input.rows=[row,{...row,id:'2',slice:'priority',candidate:null}];
 assert.equal((await disposition(input)).result.decision,'BLOCK');
});
import {compare} from './mock-comparator.mjs';
test('no provider calls; explicit mock quota and input clearance',()=>{
 assert.equal(compare([],{}).attempts,0);
 const cases=[{id:'1',cleared:true},{id:'2',cleared:true}];
 const r=compare(cases,{'1':'invalid'},{enabled:true,requestCap:1});
 assert.equal(r.attempts,1);assert.equal(r.rows[0].status,'INVALID');
 assert.equal(r.rows[1].status,'QUOTA_STOP');assert.equal(r.rows.length,2);
 assert.throws(()=>compare([{id:'1',cleared:false}],{},{enabled:true,requestCap:1}));
});
import {reserveProspective} from './prospective.mjs';
test('prospective preflight rejects absent corpus, labels and duplicate clusters',()=>{
 assert.equal(reserveProspective([],[],1).state,'BLOCKED_NO_INDEPENDENT_CASES');
 const a={id:'a',normalized_hash:'hash',cluster:'cluster',adjudication:'independent_blind_confirmed'};
 assert.equal(reserveProspective([a,{...a,id:'b'}],[],2).state,'HOLD_MANIFEST_CONFLICT');
 assert.equal(reserveProspective([{...a,label:'A'}],[],1).state,'HOLD_MANIFEST_CONFLICT');
 assert.equal(reserveProspective([a],[],2).state,'HOLD_INSUFFICIENT');
});
test('constructive positive control and harm/constant/missing controls at 4000/group',async()=>{
 const n=4000,slices=['standard','priority'];
 const rows=slices.flatMap(slice=>Array.from({length:n},(_,i)=>{
   const truth=i%2, wrong=Math.floor(i/2)%20===19;
   return {id:slice+i,slice,truth,baseline:wrong?1-truth:truth,candidate:truth};
 }));
 const check=rows=>disposition({mode:'paired',rows,expectedPairsBySlice:{standard:n,priority:n}});
 assert.equal((await check(rows)).result.decision,'PASS');
 assert.equal((await check(rows.map(x=>({...x,candidate:x.truth===1?0:x.candidate})))).result.decision,'BLOCK');
 assert.equal((await check(rows.map(x=>({...x,baseline:1})))).result.decision,'BLOCK');
 assert.equal((await check(rows.map(x=>({...x,candidate:x.slice==='priority'&&x.truth===1?0:x.candidate}))))
 .result.decision,'BLOCK');
 assert.equal((await check(rows.slice(1))).result.decision,'BLOCK');
});
