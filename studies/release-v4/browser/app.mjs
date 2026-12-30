import {preflightVerified,disposition} from '../design-core.mjs';
const pinned='72022045f190ddbc3bf94267aa446c2b85716024897ab5a56181490d94420332';
const toHex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const $=id=>document.getElementById(id);
const recognized=async()=>{
  const r=await fetch('../../../evidence/fresh-release-gate-repeat/preregistration.json');
  if(!r.ok)throw Error('Frozen policy unavailable');
  const bytes=await r.arrayBuffer();
  if(toHex(await crypto.subtle.digest('SHA-256',bytes))!==pinned)throw Error('Policy digest mismatch');
  return JSON.parse(new TextDecoder().decode(bytes));
};
async function go(){
  $('run').disabled=true;$('kind').textContent='Checking';$('explanation').textContent='';
  try{
    const spec=await recognized(),name=$('case').value;
    if(name==='historical'||name==='unknown'){
      const n=name==='historical'?60:400;
      const r=preflightVerified({standard:{positive:n,negative:n},priority:{positive:n,negative:n}},spec);
      $('kind').textContent=r.decision;
      $('explanation').textContent=r.reason+' '+(r.proof??'')+(r.closest?
        ' Minimum cost upper bound: '+r.closest.minimumCostUpper.toFixed(6)+
        ', tolerance '+r.closest.tolerance+'. Closest case: baseline 2 FN / 6 FP, candidate 0 FN / 0 FP.':'');
      return;
    }
    const rows=['standard','priority'].flatMap(slice=>Array.from({length:800},(_,i)=>{
      const truth=i%2;
      return {id:slice+i,slice,truth,baseline:name==='invalid-compare'?1:truth,
        candidate:name==='candidate-fail'?1:truth};
    }));
    const r=await disposition({mode:'paired',rows:name==='missing'?rows.slice(1):rows,
      expectedPairsBySlice:{standard:800,priority:800}});
    $('kind').textContent=r.kind;$('explanation').textContent=r.result.summary;
  }catch(e){$('kind').textContent='UNKNOWN';$('explanation').textContent=e.message;}
  finally{$('run').disabled=false;}
}
$('run').addEventListener('click',go);
