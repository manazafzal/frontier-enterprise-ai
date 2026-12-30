import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import {document} from './notice.mjs';
import {createReviewStore} from './review-store.mjs';
const url=new URL(process.env.NOTICE_TEST_URL||'http://invalid');
if(url.hostname!=='127.0.0.1'||url.pathname!=='/notice_research_test'||url.protocol!=='postgresql:')
  throw Error('disposable loopback notice database required');
const pool=new Pool({connectionString:url.href});
const q=(sql,args=[])=>pool.query(sql,args);
const {stage,confirm,state}=createReviewStore(pool);
test('actual PostgreSQL correction history and competing fictional reviewers',async()=>{
  await q(readFileSync(new URL('./review.sql',import.meta.url),'utf8'));
  console.log((await q('SELECT version()')).rows[0].version);
  const old=await document({id:'lease-demo',version:1,text:'The notice date is 2026-12-01.'});
  const p=await stage(old,'author');
  assert.equal(await state(old.id),'HOLD');
  assert.equal(await confirm(p,'author'),'HOLD');
  const r=await Promise.all([confirm(p,'reviewer-a'),confirm(p,'reviewer-b')]);
  assert.equal(r.filter(x=>x==='REVIEWED_FICTIONAL_FACT').length,1);
  assert.equal(r.filter(x=>x==='ALREADY_REVIEWED').length,1);
  const next=await document({id:old.id,version:2,
    text:'The notice date is 2026-12-01. Amendment: The notice date is 2026-12-15.'});
  const n=await stage(next,'author');
  assert.equal(await state(old.id),'HOLD');
  assert.equal(await confirm(p,'reviewer-a'),'HOLD');
  assert.equal(await confirm(n,'reviewer-a'),'REVIEWED_FICTIONAL_FACT');
  assert.equal((await q('SELECT count(*)::int n FROM notice_research.reviews')).rows[0].n,2);
  await assert.rejects(q("UPDATE notice_research.documents SET source_text='changed'"),/immutable/);
  const out=await q('SELECT case_id,version,value,reviewer_id,digest FROM notice_research.reviews ORDER BY version');
  console.log('Fictional immutable review timeline',JSON.stringify(out.rows));
  console.log('Race',JSON.stringify(r),'stale old confirmation rejected; two retained versions');
});
test('unavailable store returns HOLD, never a fabricated successful review',async()=>{
  const broken=createReviewStore({query:async()=>{throw Error('offline');}});
  assert.deepEqual(await broken.inspect('lease-demo'),
    {status:'HOLD',reason:'REVIEW_STORE_UNAVAILABLE',source:'NO_VERIFIED_RESULT'});
});
test.after(()=>pool.end());
