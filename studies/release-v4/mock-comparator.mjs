// Offline contract for an optional comparator. No provider transport, credential or billing path.
export function compare(cases, replies, {enabled=false, requestCap=0}={}){
  if(!enabled)return {status:'DISABLED',attempts:0,rows:[]};
  if(!Array.isArray(cases)||!Number.isInteger(requestCap)||requestCap<0)
    throw Error('invalid manifest');
  if(new Set(cases.map(r=>r.id)).size!==cases.length||cases.some(r=>!r.cleared))
    throw Error('duplicate or uncleared input');
  const rows=[];let attempts=0;
  for(const c of cases){
    if(attempts>=requestCap){rows.push({id:c.id,status:'QUOTA_STOP',label:null});continue;}
    attempts++;
    const reply=replies[c.id];
    rows.push({id:c.id,status:reply===undefined?'UNAVAILABLE':/^[AB]$/.test(reply)?'VALID':'INVALID',
      label:reply==='A'?'A':reply==='B'?'B':null});
  }
  return {status:'MOCK_ONLY',attempts,rows};
}
