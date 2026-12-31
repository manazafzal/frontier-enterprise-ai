import assert from "node:assert/strict";
import test from "node:test";
import {
  FIELDS, VOCAB, makeDocument, makeManifest, propose, reviewManifest,
} from "../edge/facts.mjs";
import { notice } from "../edge/notice.mjs";
const profile = (changes={}) => FIELDS.map(f =>
  VOCAB[f][changes[f] ?? ({role:"sole", date:"current"}[f] ?? "yes")]
).filter(Boolean).join("\n");
const note = (text, version=1) => makeDocument({id:"synthetic-case",version,text});
const review = async (text) => {
  const b=await makeManifest(await note(text));
  const confirmation={manifestSha256:b.manifestSha256, author:"sample-author",
    reviewer:"sample-reviewer",fields:FIELDS,reviewKind:"FICTIONAL_OPERATOR_REVIEW"};
  return reviewManifest(b,{activeHash:b.manifestSha256,confirmation});
};
test("malformed identifiers and unsafe version numbers rejected",async()=>{
  for(const id of [null,undefined,42,true,{},["lease"]])
    await assert.rejects(makeDocument({id,version:1,text:profile()}));
  for(const version of [0,1.5,Infinity,Number.MAX_SAFE_INTEGER+1])
    await assert.rejects(makeDocument({id:"lease",version,text:profile()}));
});
test("malformed unicode rejected before UTF8 hashing",async()=>{
  for(const text of ["broken \ud800", "\udc00 invalid"])
    await assert.rejects(note(text));
});
test("supplied document metadata revalidated in proposer",async()=>{
  const d=await note(profile());
  for(const bad of [{...d,id:null},{...d,version:Number.MAX_SAFE_INTEGER+1}])
    await assert.rejects(propose(bad));
});
test("full-line and contextual duplicate in the same draft remains uncertain",async()=>{
  const text=profile({personal:"no"})+"\nReviewer transcript: “"+VOCAB.personal.no+"” was questioned.";
  const r=await review(text);
  assert.equal(r.status,"HOLD");
  assert.equal(r.proof_trace.leaves.find(x=>x.field==="personal").truth,"UNKNOWN");
});
test("ordinary uncertain, conflicting and reformatted evidence stays HOLD",async()=>{
  for(const text of [
    profile({personal:"unknown"})+"\nCorporate numbers only, maybe.",
    profile()+"\n"+VOCAB.role.clerical,
    profile()+"\n"+VOCAB.date.before,
    profile()+"\n"+VOCAB.personal.yes,
    profile()+"\nAn exception applies to the tenancy.",
    profile()+"\nThis draft may be superseded.",
    profile().replaceAll("\n","\r\n"),
    profile({date:"unknown"})+"\n15/12/2026 decision expected.",
  ]) assert.equal((await review(text)).status,"HOLD");
});
test("plain positive and negative clear review remain distinct",async()=>{
  assert.equal((await review(profile())).status,"DISCLOSURE_REVIEW");
  assert.equal((await review(profile({role:"clerical"}))).status,"NOT_TRIGGERED");
});
test("Unicode source bytes preserved; curlys and accents outside exact phrase remain UNKNOWN",async()=>{
  const d=await note("🏡 Décision — § 1\n"+profile({role:"unknown"})+
    "\nThe program materially informs the reviewer’s decision." );
  const facts=await propose(d);
  assert.equal(facts.role.value,"substantial");
  assert.equal(d.text.slice(facts.role.text_span.start,facts.role.text_span.end),VOCAB.role.substantial);
  const curly=await note(profile({role:"unknown"})+'\nThe program materially informs the reviewer\'s decision.');
  assert.equal((await propose(curly)).role.value,"unknown");
});
test("reviewer amended a note; stale original cannot become reviewed",async()=>{
  const first=await makeManifest(await note(profile({personal:"no"}),1));
  const second=await makeManifest(await note(profile(),2));
  const confirmation={manifestSha256:first.manifestSha256,author:"sample-author",
    reviewer:"sample-reviewer",fields:FIELDS,reviewKind:"FICTIONAL_OPERATOR_REVIEW"};
  assert.equal((await reviewManifest(first,{confirmation,activeHash:second.manifestSha256})).reason,
    "STALE_SOURCE_REVISION");
  assert.equal((await reviewManifest(second,{confirmation,activeHash:second.manifestSha256})).status,"HOLD");
  assert.equal((await reviewManifest(second,{confirmation:{...confirmation,manifestSha256:second.manifestSha256},
    activeHash:second.manifestSha256})).status,"DISCLOSURE_REVIEW");
});
test("lease notice grammar and offset controls",async()=>{
  const d=await note("🏡 Lease L1\nAmount 500 AUD\nNotice date 2026-12-15");
  const n=await notice(d);
  assert.equal(n.value,"2026-12-15");
  assert.equal(Buffer.from(d.text).subarray(n.byte_start,n.byte_end).toString(),n.quote);
  assert.equal(n.disposition,"HOLD");
  for(const text of [
    d.text+"\nAmendment: date pending.",
    d.text.replace("2026-12-15","2026-12-16"),
    d.text.replace("Amount 500","Amount 5,000"),
    d.text.replaceAll("\n","\r\n"),
  ]) assert.equal((await notice(await note(text))).value,"UNKNOWN");
});
test("document bound: 4096 UTF16 code units accepted, 4097 rejected",async()=>{
  const d=await note("a".repeat(4096));
  assert.equal((await propose(d)).date.value,"unknown");
  await assert.rejects(note("a".repeat(4097)));
});
test("actual curated read-only response handler produces HOLD or clear unavailable",async()=>{
  const {readFile}=await import("node:fs/promises");
  const {sha}=await import("../edge/facts.mjs");
  const file=path=>readFile(new URL("../evidence/"+path,import.meta.url),"utf8");
  const cases=JSON.parse(await file("fixtures.json")).filter(x=>x.version===1)
    .map(x=>({...x,activeHash:x.manifestSha256}));
  const anchors=JSON.parse(await file("anchors.json"));
  const reportText=await file("model-evaluation.json");
  const fixture={cases,anchors,modelEvidence:{
    runId:"smollm2-q4-12-cases-v1",reportText,reportSha256:await sha(reportText),
    rawSha256:await sha(await file("model-raw-output.json")),
    rubricSha256:await sha(await file("model-preregistered-rubric.json")),
    persistedAt:"2026-12-30T00:00:00Z",
  }};
  let handler;
  const originalFetch=globalThis.fetch;
  const originalDeno=globalThis.Deno;
  try {
    let unavailable=false;
    globalThis.Deno={serve:f=>{handler=f;},env:{
      get:n=>({SUPABASE_URL:"https://local-fixture.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture-only"}[n]),
    }};
    globalThis.fetch=async()=>unavailable?new Response("",{status:503}):
      new Response(JSON.stringify(fixture),{headers:{"Content-Type":"application/json"}});
    await import("../edge/index.ts");
    const request=new Request("http://127.0.0.1/decision-register-v3");
    const response=await handler(request);
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.status,"HOLD");
    assert.equal(body.cases.length,11);
    assert.ok(body.cases.every(x=>x.status==="HOLD"&&x.human_override_rate===null));
    for (const x of body.cases) {
      const {receiptSha256,...payload}=x.decisionObject;
      assert.equal(x.decisionObject.status,"HOLD");
      assert.equal(x.decisionObject.reviewerCapacity.allocated,0);
      assert.ok(x.decisionObject.missingEvidence.includes("independentReview"));
      assert.equal(await sha(JSON.stringify(payload)),receiptSha256);
    }
    unavailable=true;
    const failure=await handler(request);
    assert.equal(failure.status,503);
    assert.deepEqual(await failure.json(),{error:"REGISTER_UNAVAILABLE",status:"HOLD"});
  } finally {
    globalThis.fetch=originalFetch;
    if(originalDeno===undefined)delete globalThis.Deno;else globalThis.Deno=originalDeno;
  }
});
