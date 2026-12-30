// This is a pre-inference guard, not proof of human label independence.
export function reserveProspective(records,history,requiredCount){
 if(!Array.isArray(records)||!Array.isArray(history)||!Number.isSafeInteger(requiredCount)||requiredCount<1)
  throw Error('invalid manifest');
 if(records.length===0)return {state:'BLOCKED_NO_INDEPENDENT_CASES',count:0};
 const ids=new Set(), hashes=new Set(history.map(x=>x.normalized_hash)), clusters=new Set(history.map(x=>x.cluster));
 for(const row of records){
  if(!row.id||ids.has(row.id)||!row.normalized_hash||hashes.has(row.normalized_hash)
    ||!row.cluster||clusters.has(row.cluster)||row.adjudication!=='independent_blind_confirmed'
    ||Object.hasOwn(row,'label')) return {state:'HOLD_MANIFEST_CONFLICT'};
  ids.add(row.id);hashes.add(row.normalized_hash);clusters.add(row.cluster);
 }
 return {state:records.length<requiredCount?'HOLD_INSUFFICIENT':'READY_FOR_MANUAL_INDEPENDENCE_REVIEW',
   count:records.length};
}
