import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {pathToFileURL} from 'node:url';
import * as local from '../edge/facts.mjs';
import * as localUtf8 from '../utf8/utf8.mjs';
if(!process.argv[2]) throw Error('explicit local staging checkout required');
const base=resolve(process.argv[2],'architecture/public-staging-v3/backend/modules/register');
const staged=await import(pathToFileURL(resolve(base,'facts.mjs')));
const stagedUtf8=await import(pathToFileURL(resolve(base,'utf8.mjs')));
const fixtures=JSON.parse(readFileSync(new URL('../evidence/fixtures.json',import.meta.url)));
let count=0;
for(const f of fixtures){
  const b=JSON.parse(f.manifestText);
  const source=await local.makeDocument(b.document);
  const a=await local.makeManifest(source);
  const c=await staged.makeManifest(await staged.makeDocument(b.document));
  assert.deepEqual(a,c);
  for(const activeHash of [a.manifestSha256,'0'.repeat(64)]) {
    assert.deepEqual(await local.reviewManifest(a,{activeHash}),await staged.reviewManifest(c,{activeHash}));
    count++;
  }
}
for(const [text,quote] of [['日本語 — café 🧪 notice','notice'],['😀 hello','hello']]){
 const start=text.indexOf(quote),span={start,end:start+quote.length,text:quote};
 assert.deepEqual(localUtf8.utf8Span(text,span),stagedUtf8.utf8Span(text,span));
}
console.log('Source-level parity: 12 manifests, '+count+' current/stale evaluations and two UTF8 cases.');
console.log('Local published staging source only; not a remote runtime/deployment check.');
