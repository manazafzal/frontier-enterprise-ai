import { makeDocument, validReviewIdentity } from '../edge/facts.mjs';
import { utf8Span } from '../utf8/utf8.mjs';
const ISO='(\\d{4}-\\d{2}-\\d{2})';
const exact = new RegExp('^The notice date is '+ISO+'\\.$');
const paraphrase = new RegExp('^(?:Notice must be given on|Give notice on) '+ISO+'\\.$');
const amendment = new RegExp('^The notice date is '+ISO+'\\. Amendment: The notice date is '+ISO+'\\.$');
const context = /^(?:注記：家賃は変更なし。|🗂️ Rent unchanged\.)\n/;
const validDate=(v)=>{
  try {return new Date(v+'T00:00:00.000Z').toISOString().slice(0,10)===v;} catch{return false;}
};
export async function document(x) {
  return makeDocument({id:x.id,version:x.version,text:x.text});
}
const unknown=(doc,reason)=>({schema:'notice-proposal-v1',field:'notice_date',value:'UNKNOWN',
  source:{id:doc.id,version:doc.version,sha256:doc.sha256},quote:null,span:null,reason});
async function current(doc,active) {
  const verified=await document(doc);
  return doc.sha256===verified.sha256 && doc.id===active.id &&
    doc.version===active.version && doc.sha256===active.sha256;
}
function result(doc,value,quote,start,reason) {
  return {schema:'notice-proposal-v1',field:'notice_date',value,
    source:{id:doc.id,version:doc.version,sha256:doc.sha256},quote,
    span:utf8Span(doc.text,{start,end:start+quote.length,text:quote}),reason};
}
// New task, not APP eligibility. This finite syntax does not infer legal effect.
export async function extract(doc,active) {
  if (!await current(doc,active)) return unknown(doc,'STALE_OR_INVALID_SOURCE');
  const body=doc.text.replace(context,''); const offset=doc.text.length-body.length;
  const amend=amendment.exec(body);
  const m=exact.exec(body)||paraphrase.exec(body);
  if(amend && doc.version===2 && validDate(amend[1]) && validDate(amend[2])) {
    const prefix='Amendment: ';
    const start=doc.text.indexOf(prefix)+prefix.length;
    return result(doc,amend[2],doc.text.slice(start),start,'EXPLICIT_AMENDMENT');
  }
  if(m && validDate(m[1])) return result(doc,m[1],body,offset,'SUPPORTED_NARROW_SYNTAX');
  return unknown(doc,'OUTSIDE_NARROW_GRAMMAR');
}
export async function phraseControl(doc,active) {
  if(!await current(doc,active)) return unknown(doc,'STALE_OR_INVALID_SOURCE');
  const m=exact.exec(doc.text);
  return m&&validDate(m[1]) ? result(doc,m[1],doc.text,0,'EXACT_LINE_CONTROL') :
    unknown(doc,'CONTROL_ABSTAIN');
}
// Model proposals can propose, never confirm. Quote must be entire controlling span.
export async function verify(doc,active,p) {
  const canonical=await extract(doc,active);
  if(canonical.value==='UNKNOWN') return canonical;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fields=new Set(['schema','field','value','source','quote','span','reason']);
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!fields.has(k)) ||
    !same(p.source,canonical.source)||p.schema!==canonical.schema||p.field!==canonical.field ||
    p.value!==canonical.value||p.quote!==canonical.quote||!same(p.span,canonical.span))
    return unknown(doc,'UNSUPPORTED_OR_INCONSISTENT_PROPOSAL');
  return canonical;
}
export function disposition(p,review=null) {
  if(p.value==='UNKNOWN'||!review||review.kind!=='FICTIONAL_REVIEW'||review.author===review.reviewer ||
    !validReviewIdentity(review.author)||!validReviewIdentity(review.reviewer)||review.value!==p.value||
    review.sourceDigest!==p.source.sha256||review.sourceVersion!==p.source.version)
    return {status:'HOLD',reason:'NO_INDEPENDENT_CURRENT_SUPPORT'};
  return {status:'REVIEWED_FICTIONAL_FACT',reason:'SIMULATED_CONFIRMATION_ONLY'};
}
