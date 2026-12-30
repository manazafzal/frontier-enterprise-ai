import {exactLower,run} from '../../apps/release-gate-review.mjs';
export function preflightVerified(groups,spec){
 const keys=['priority','standard'];
 if(!groups||Object.keys(groups).sort().join(',')!==keys.join(',')
   ||keys.some(k=>!Number.isSafeInteger(groups[k]?.positive)||!Number.isSafeInteger(groups[k]?.negative)
   ||groups[k].positive<0||groups[k].negative<0)) return {decision:'UNKNOWN',reason:'Malformed counts'};
 const failures=[];
 for(const k of keys){
  const {positive:p,negative:n}=groups[k];
  if(p+n<spec.pairedPolicy.minSliceN)failures.push(k+' below minimum slice N');
  const lower=exactLower(p,p,.05/12);
  if(lower===null||lower<.85) failures.push(k+' perfect recall fails lower floor');
 }
 if(failures.length)return {decision:'DESIGN_INFEASIBLE',reason:failures.join('; '),proof:'absolute upper ceiling'};
 if(keys.every(k=>groups[k].positive===60&&groups[k].negative===60)){
  return {decision:'DESIGN_INFEASIBLE',reason:'zero qualifying paired cost passes',
    proof:'Reproduce evidence/feasibility.json; 1,960 qualifying tables per group.',
    closest:{baselineFN:2,baselineFP:6,candidateFN:0,candidateFP:0,sharedFN:0,sharedFP:0,
      minimumCostUpper:0.6388577440013739,tolerance:0}};
 }
 return {decision:'UNKNOWN',reason:'No exhaustive feasibility proof for this shape; run planning simulation'};
}

export async function disposition(input){
 const result=await run(input);
 if(!result.metrics?.intendedPairs||result.metrics.intendedPairs!==result.metrics.completePairs)
  return {kind:'INSUFFICIENT_OR_INVALID',result};
 if(result.metrics.baselineDisposition==='REJECT COMPARATOR')return {kind:'COMPARATOR_INVALID',result};
 if(result.metrics.candidateDisposition==='WITHHOLD')return {kind:'CANDIDATE_ABSOLUTE_BLOCK',result};
 if(result.decision==='PASS')return {kind:'EVIDENCE_PASSES_LOCAL_POLICY_ONLY',result};
 if(result.metrics.absoluteDecision==='BLOCK')return {kind:'ABSOLUTE_QUALITY_BLOCK',result};
 return {kind:'RELATIVE_BLOCK',result};
}
