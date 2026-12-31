import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonical} from '../controls/assurance-core/canonical.mjs';
import {nonceKey, claimNonce} from '../controls/assurance-core/nonce.mjs';
import {boundedJson} from '../controls/assurance-core/http.mjs';
import {createAgentGateway} from '../apps/agent-gateway.mjs';

test('stable types, nested order and integer precision',()=>{
  assert.equal(canonical({b:-0,a:10n}), '{"a":{"$integer":"10"},"b":0}');
  assert.notEqual(canonical(123n),canonical('123'));
  const cyclic={};cyclic.x=cyclic;
  for(const x of [cyclic,NaN,Infinity,new Date(),{$integer:'123'},new Set()])
    assert.throws(()=>canonical(x));
  assert.throws(()=>canonical(Array.from({length:25}).reduce(a=>[a],1)));
});
test('nonce identity is a tuple and unavailable is a distinct result', async()=>{
  assert.notEqual(nonceKey('a:b','c'),nonceKey('a','b:c'));
  const r=await claimNonce({consumeNonce:async()=>{throw Error('offline');}}, {tenant:'a',nonce:'x'});
  assert.deepEqual(r,{accepted:false,reason:'STORE_UNAVAILABLE'});
});
test('streamed payloads stop at the byte limit',async()=>{
  assert.deepEqual(await boundedJson(new Response('{"x":1}'),7),{x:1});
  await assert.rejects(boundedJson(new Response(new Uint8Array(9*1024*1024))),{code:'UPSTREAM_LIMIT'});
});
test('5000 sequential pings remain valid and prior numeric IDs remain reserved',async()=>{
  const g=createAgentGateway({
    identity:{tenant:'demo',actor:'operator',allowedTools:[]},
    upstream:async()=>null, store:{reserve:async()=>({accepted:true})},
    signer:{sign:async()=>({})},approvalSecret:'synthetic-fixture-only-local-reliability',
  });
  const ping=id=>g.handle({jsonrpc:'2.0',method:'ping',id});
  for(let i=1;i<=5000;i++) assert.deepEqual((await ping(i)).result,{});
  assert.equal((await ping(1)).error.code,-32600);
  assert.equal((await ping(4097)).error.code,-32600);
});
