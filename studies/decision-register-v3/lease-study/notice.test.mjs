import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {document,extract,phraseControl,verify,disposition} from './notice.mjs';
const f=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
test('fixed labelled semantic fixture: supported span and correct abstention',async()=>{
  for(const x of f) {
    const d=await document(x);
    const a=x.activeVersion?await document({...x,version:x.activeVersion,text:'Source replaced.'}):d;
    const p=await extract(d,a);
    assert.equal(p.value,x.expected??'UNKNOWN',x.id);
    assert.equal(disposition(p).status,'HOLD');
    if(p.span) assert.equal(new TextDecoder('utf-8',{fatal:true}).decode(
      new TextEncoder().encode(d.text).slice(p.span.byte_start,p.span.byte_end)),p.quote);
  }
});
test('semantic support and byte boundaries cannot be replaced by literal substring',async()=>{
  const d=await document(f[7]); const p=await extract(d,d);
  assert.equal(p.value,'UNKNOWN');
  const positive=await document(f[8]); const valid=await extract(positive,positive);
  const invalid={...valid,span:{...valid.span,byte_start:1}};
  assert.equal((await verify(positive,positive,invalid)).value,'UNKNOWN');
  assert.equal((await verify(positive,positive,{...valid,value:'2026-12-01'})).value,'UNKNOWN');
  assert.equal((await verify(positive,positive,{...valid,source:{...valid.source,version:2}})).value,'UNKNOWN');
  assert.equal((await verify(positive,positive,valid)).value,valid.value);
  assert.equal((await verify(positive,positive,{...valid,confirmed_by:'author'})).value,'UNKNOWN');
  assert.equal((await verify(positive,positive,{...valid,quote:'2026-12-15'})).value,'UNKNOWN');
  assert.equal((await phraseControl(positive,positive)).value,'UNKNOWN');
});
test('amended source invalidates a simulated independent review',async()=>{
  const old=await document(f[0]);const prior=await extract(old,old);
  const review={kind:'FICTIONAL_REVIEW',author:'author',reviewer:'reader',
    sourceDigest:old.sha256,sourceVersion:1,value:prior.value};
  assert.equal(disposition(prior,review).status,'REVIEWED_FICTIONAL_FACT');
  const active=await document({...f[2],id:old.id}); const next=await extract(active,active);
  assert.equal((await extract(old,active)).value,'UNKNOWN');
  assert.equal(disposition(next,review).status,'HOLD');
  assert.equal(disposition(next,{...review,author:'reader'}).status,'HOLD');
  assert.equal(disposition(next,{...review,value:next.value,sourceVersion:2,
    sourceDigest:active.sha256}).status,'REVIEWED_FICTIONAL_FACT');
});
