import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execute,memoryStore} from '../server-core.mjs';
import {run as ledger} from '../apps/ledgertrace.mjs';
import {run as causal,fixture} from '../apps/causalguard.mjs';
import {run as grid} from '../apps/gridshift-live.mjs';
import {run as filing} from '../apps/filingverifier.mjs';

test('an active claim survives capacity pressure until expiry',async()=>{
  let clock=1000;
  const store=memoryStore({limit:1,now:()=>clock});
  assert.equal(await store.consumeNonce('first',2),true);
  assert.equal((await store.consumeNonce('next',3)).reason,'STORE_UNAVAILABLE');
  assert.equal(await store.consumeNonce('first',2),false);
  clock=2000;
  assert.equal(await store.consumeNonce('next',3),true);
  await store.put('old',1);await store.put('new',2);
  assert.equal(await store.get('old'),undefined);
  clock+=300001;
  assert.equal(await store.get('new'),undefined);
});
test('billing never discards caller invoices or silently chooses sample accounts',async()=>{
  const inputs=[{invoices:[]},{mode:'fixture',invoices:[]},{events:null},{invoice:[]},[]];
  for (const input of inputs) assert.equal((await ledger(input)).details.code,'VALIDATION_FAILED');
  const r=await execute('ledgertrace',ledger,{mode:'fixture'},{},{store:memoryStore()});
  assert.equal(r.provenance.receiptPersistence,'EPHEMERAL');
  assert.equal(r.provenance.inputSource,'SYNTHETIC_FIXTURE');
  assert.equal(r.provenance.signing,'UNSIGNED');
  assert.equal(r.provenance.traceId,r.receipt.id);
});
test('chosen controls apply to the entry point',async()=>{
  const rows=fixture();
  for(const opt of [null,[],{method:'other'},{rows,minCell:21},{rows,minPropensity:0.25},
    {rows,maxBalance:-1},{rows:null},{method:'did',preTrendTolerance:-1}])
    assert.equal((await causal(opt)).decision,'REFUSE');
});
test('reject invalid grid inputs before requesting a feed',async()=>{
  let reads=0;
  for(const input of [null,[],42]) {
    const r=await grid(input,{fetchJson:async()=>{reads++;}});
    assert.equal(r.details.code,'VALIDATION_FAILED');
  }
  assert.equal(reads,0);
});
test('feed diagnostics preserve historical decision and withhold internal details',async()=>{
  const r=await grid({}, {fetchJson:async()=>{throw Object.assign(Error('private detail'),{name:'TimeoutError'});}});
  assert.equal(r.decision,'BLOCK');
  for(const f of Object.values(r.details.feeds)) assert.equal(f.code,'UPSTREAM_TIMEOUT');
  assert.ok(!JSON.stringify(r).includes('private detail'));
});
test('wrong issuer is distinct from missing evidence and stays withheld',async()=>{
  const r=await filing({}, {fetchJson:async()=>({data:{cik:1,facts:{'us-gaap':{}}}})});
  assert.equal(r.decision,'ABSTAIN');
  assert.equal(r.details.code,'CIK_MISMATCH');
});
