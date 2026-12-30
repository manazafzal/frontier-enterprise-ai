import {createReadStream,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {tango,klEventInterval,wilson} from '../../apps/evaldiff.mjs';
import {exactLower,run} from '../../apps/release-gate-review.mjs';
import assert from 'node:assert/strict';
const alpha=.05/9, absAlpha=.05/12;
const caches=[new Map(),new Map(),new Map()];
function cached(i,args,fn){
  const key=args.join(':'); if(!caches[i].has(key)) caches[i].set(key,fn(...args));
  return caches[i].get(key);
}
const cp=(k,n)=>cached(0,[k,n,absAlpha],exactLower);
const kl=(k,n)=>cached(1,[k,n,alpha/8],klEventInterval);
const tg=(w,l,n)=>cached(2,[w,l,n,alpha],tango);
const sum=x=>x.reduce((a,b)=>a+b,0);
function absolute(pos,neg){
 const p=sum(pos),n=sum(neg);
 return [[pos[0]+pos[1],neg[0]+neg[1]],[pos[0]+pos[2],neg[0]+neg[2]]].every(([tp,tn])=>{
   const pp=tp+n-tn;
   return p>0&&n>0&&pp>0&&pp<p+n
     &&tp/p>=.95&&cp(tp,p)>=.85&&tn/n>=.85&&cp(tn,n)>=.75
     &&tp/pp>=.85&&cp(tp,pp)>=.75;
 });
}
function paired(pos,neg){
 const p=sum(pos),n=p+sum(neg);
 const l=pos[1]+neg[1],w=pos[2]+neg[2];
 const cost=10*(kl(pos[1],n).upper-kl(pos[2],n).lower)
   +kl(neg[1],n).upper-kl(neg[2],n).lower;
 return {accuracy:tg(w,l,n).lower>=-.1,recall:tg(pos[2],pos[1],p).lower>=-.1,cost:cost<=1e-12};
}
function assess(counts){
 const [p0,n0,p1,n1]=counts;
 const pairs=[[p0,n0],[p1,n1],[p0.map((x,i)=>x+p1[i]),n0.map((x,i)=>x+n1[i])]];
 const a=pairs.slice(0,2).every(([p,n])=>absolute(p,n));
 const stats=pairs.map(([p,n])=>paired(p,n));
 return {absolute:a,accuracy:stats.every(s=>s.accuracy),recall:stats.every(s=>s.recall),cost:stats.every(s=>s.cost)};
}
function toRows(counts){
 const rows=[];const slices=['standard','priority'];
 for(let g=0;g<2;g++)for(let t=0;t<2;t++){
  const truth=1-t;
  const c=counts[2*g+t];
  for(let k=0;k<4;k++)for(let j=0;j<c[k];j++) rows.push({
    id:String(rows.length),slice:slices[g],truth,
    baseline:k===0||k===1?truth:1-truth,candidate:k===0||k===2?truth:1-truth});
 }return rows;
}
const summary={};let validations=0;
for await(const line of createInterface({input:createReadStream('evidence/power-draws.jsonl')})){
 const [n,name,c]=JSON.parse(line), key=n+':'+name;
 const v=assess(c), pass=Object.values(v).every(Boolean);
 const s=summary[key]??={n:0,pass:0,absolute:0,accuracy:0,recall:0,cost:0};
 s.n++;s.pass+=+pass;
 for(const [k,val] of Object.entries(v))s[k]+=+!val;
 if(s.n===1){
   const actual=await run({mode:'paired',rows:toRows(c),expectedPairsBySlice:{standard:n,priority:n}});
   assert.equal(actual.decision==='PASS',pass,key);validations++;
 }
}
for(const s of Object.values(summary)){s.passRate=s.pass/s.n;s.mcWilson95=wilson(s.pass,s.n);}
writeFileSync('evidence/power.json',JSON.stringify({scope:'synthetic iid planning; fixed balanced groups',
  wrapperComparisons:validations,summary},null,2)+'\n');
console.log('complete',validations,'scenarios checked');
