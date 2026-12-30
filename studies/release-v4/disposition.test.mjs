import test from 'node:test';
import assert from 'node:assert/strict';
import {disposition,preflight} from './preflight.mjs';
const n=800;
function fixture(base,cand){
  return ['standard','priority'].flatMap(slice=>Array.from({length:n},(_,i)=>{
    const truth=i%2;
    return {id:slice+i,slice,truth,baseline:base(truth,i),candidate:cand(truth,i)};
  }));
}
const identity=x=>x;
const request=rows=>({mode:'paired',rows,expectedPairsBySlice:{standard:n,priority:n}});
test('disposition distinguishes invalid comparator despite completed intended cases',async()=>{
  const x=await disposition(request(fixture(()=>1,identity)));
  assert.equal(x.kind,'COMPARATOR_INVALID');
  assert.equal(x.result.decision,'BLOCK');
});
test('valid comparator and failing candidate are distinct',async()=>{
  const x=await disposition(request(fixture(identity,()=>1)));
  assert.equal(x.kind,'CANDIDATE_ABSOLUTE_BLOCK');
});
test('incomplete input precedes any comparative decision',async()=>{
  const x=await disposition(request(fixture(identity,identity).slice(1)));
  assert.equal(x.kind,'INSUFFICIENT_OR_INVALID');
});
test('unsupported design is unknown unless a proof exists',()=>{
  assert.equal(preflight({standard:{positive:60,negative:60},priority:{positive:60,negative:60}}).decision,
    'DESIGN_INFEASIBLE');
  assert.equal(preflight({standard:{positive:400,negative:400},priority:{positive:400,negative:400}}).decision,
    'UNKNOWN');
});
