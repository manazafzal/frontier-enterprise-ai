// Run from the Frontier repository with both sibling checkouts available.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const m=read('site-manifest.json');
const expected=Object.fromEntries(m.featured.map(p=>[p.id,p.cases]));
const lab=process.env.LAB_ROOT||'../enterprise-ai-systems-lab';
const proof=process.env.PROOF_ROOT||'../last-review-slot';
let total=0;
for(const [name,base,id] of [
  ['agent-gateway','.','gateway'],['decision-register','.','register'],['release-gate','.','release'],
  ['incident-atlas',lab,'atlas'],['datachronos',lab,'datachronos']
]){
  const index=read(join(base,'evidence/scenario-assurance',id,'cases-index.json'));
  assert.equal(index.cases,expected[name]);
  assert.equal(index.passed,index.cases);
  assert.equal(Object.values(index.families).reduce((a,b)=>a+b,0),index.cases);
  assert.equal(index.shards.reduce((a,b)=>a+b.count,0),index.cases);
  assert.equal(new Set(index.shards.map(s=>s.path)).size,index.shards.length);
  total+=index.cases;
}
let scheduled=0;
for(const file of ['cases.summary.json','gerrit-summary.json']){
  const data=read(join(proof,'v3/evidence/scenario-campaign',file));
  assert.equal(data.pass,data.cases);
  assert.equal(data.fail,0);
  scheduled+=data.cases;
}
assert.equal(scheduled,expected.proofweave);
total+=scheduled;
const target=process.argv[2]==='--expect'?Number(process.argv[3]):7940;
assert.equal(total,target);
console.log(total,'historical cases accounted for by index. Run native suites for fresh results.');
