import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgeStore} from '../bridge-store.mjs';
const env={FRONTIER_DB_BRIDGE:'https://example.supabase.co/functions/v1/frontier-bridge',
  FRONTIER_BRIDGE_TOKEN:'test-only'};
test('offline, HTTP failure and unparseable replies never count as successful writes',async()=>{
  for (const transport of [async()=>{throw Error('offline');},async()=>new Response(null,{status:503}),
    async()=>new Response('not json'),async()=>new Response(new Uint8Array(9*1024*1024))]) {
    const store=bridgeStore(env,transport);
    assert.deepEqual(await store.consumeNonce('synthetic'),{accepted:false,reason:'STORE_UNAVAILABLE'});
    await assert.rejects(store.receipt({}));
  }
});
test('bridge distinguishes accepted requests from a negative reply',async()=>{
  const consume=accepted=>bridgeStore(env,async()=>Response.json({accepted})).consumeNonce('fixture');
  assert.equal(await consume(true),true);
  assert.deepEqual(await consume(false),{accepted:false,reason:'REPLAY_DETECTED'});
});
