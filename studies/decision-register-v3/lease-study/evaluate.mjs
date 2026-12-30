import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { document,extract,phraseControl,verify,disposition } from './notice.mjs';
const fixtures=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
const raw=process.argv[2]?readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse):null;
if(raw && (raw.length!==fixtures.length||new Set(raw.map(x=>x.id)).size!==fixtures.length))
  throw Error('raw manifest mismatch');
function modelProposal(doc,row){
  let x;
  try {
    if((row.raw.match(/"value"\s*:/g)||[]).length!==1 ||
      (row.raw.match(/"quote"\s*:/g)||[]).length!==1) return null;
    x=JSON.parse(row.raw.trim());
  } catch {return null;}
  if(!x||Object.keys(x).length!==2||!Object.hasOwn(x,'value')||!Object.hasOwn(x,'quote')||
    typeof x.value!=='string'||typeof x.quote!=='string') return null;
  if(x.value==='UNKNOWN'&&x.quote==='')return null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(x.value)||!x.quote)return null;
  const index=doc.text.indexOf(x.quote);
  const unique=index>=0 && doc.text.indexOf(x.quote,index+1)<0;
  const enc=new TextEncoder();
  return {schema:'notice-proposal-v1',field:'notice_date',value:x.value,
    source:{id:doc.id,version:doc.version,sha256:doc.sha256},quote:x.quote,
    span:unique?{byte_start:enc.encode(doc.text.slice(0,index)).length,
      byte_end:enc.encode(doc.text.slice(0,index+x.quote.length)).length,
      offset_encoding:'UTF-8',end_exclusive:true}:null};
}
const rows=[];
for(const f of fixtures){
  const d=await document(f);
  const active=f.activeVersion?await document({...f,version:f.activeVersion,text:'Source replaced.'}):d;
  const row={id:f.id,kind:f.kind,expected:f.expected??'UNKNOWN',source:d,active,
    phrase:await phraseControl(d,active),boundedExtraction:await extract(d,active)};
  if(raw){
    const source=raw.find(x=>x.id===f.id||x.id==='register/'+f.id);
    if(!source)throw Error('missing output '+f.id);
    const expectedPromptSuffix='Source:\n'+f.text;
    if(typeof source.exact_prompt!=='string'||!source.exact_prompt.includes(expectedPromptSuffix) ||
      source.prompt_hash!==createHash('sha256').update(source.exact_prompt).digest('hex') ||
      source.kernel_network_socket_denied!==true)
      throw Error('model prompt mismatch '+f.id);
    const p=modelProposal(d,source);
    row.localModel={value:p?.value??'UNKNOWN',quote:p?.quote??null,raw:source};
    row.checkedLocalModel=await verify(d,active,p);
  }
  rows.push(row);
}
const fields=['phrase','boundedExtraction',...(raw?['localModel','checkedLocalModel']:[])];
const summary={};
for(const field of fields){
 const known=rows.filter(x=>x.expected!=='UNKNOWN');
 const proposed=rows.filter(x=>x[field].value!=='UNKNOWN');
 const valueCorrect=proposed.filter(x=>x[field].value===x.expected);
 const supported=proposed.filter(x=>x[field].value===x.expected &&
    x[field].quote===x.boundedExtraction.quote);
 const quoteValid=proposed.filter(x=>typeof x[field].quote==='string' && x.source.text.includes(x[field].quote));
 summary[field]={cases:rows.length,known:known.length,proposed:proposed.length,
   correctValues:valueCorrect.length,supported:supported.length,
   supportedPrecision:proposed.length?supported.length/proposed.length:null,
   knownRecall:supported.length/known.length,unsupportedProposals:proposed.length-supported.length,
   validQuoteCount:quoteValid.length,abstentions:rows.length-proposed.length,
   coverage:proposed.length/rows.length,
   falseConfirmations:proposed.filter(x=>disposition({...x[field],source:x.source}).status!=='HOLD').length};
}
console.log(JSON.stringify({scope:'Fictional author-labelled finite grammar; no human review or legal action',
  runtime:process.version,modelMode:raw?'NEW_LOCAL_GENERATION_SUPPLIED':'NOT_RUN',summary,rows},null,2));
