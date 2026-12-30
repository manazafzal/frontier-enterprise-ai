import {extract,verify} from './notice.mjs';
// Trusted local operator; caller supplies an isolated PostgreSQL pool. No real identity or public authority.
export function createReviewStore(pool) {

const q=(sql,args=[])=>pool.query(sql,args);
async function transaction(fn) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL statement_timeout = '2s'");
    await c.query("SET LOCAL lock_timeout = '1s'");
    const result=await fn(c); await c.query('COMMIT'); return result;
  }
  catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();}
}
async function stage(doc,author) {
  // Same exact verified bytes on admission. Case head changes are serialised.
  const p=await extract(doc,doc); const checked=await verify(doc,doc,p);
  await transaction(async c=>{
    const {rows}=await c.query('SELECT * FROM notice_research.heads WHERE case_id=$1 FOR UPDATE',[doc.id]);
    if(rows.length && (doc.version!==rows[0].version+1||author!==rows[0].author_id))throw Error('stale head');
    if(!rows.length && doc.version!==1) throw Error('initial version');
    await c.query('INSERT INTO notice_research.documents VALUES($1,$2,$3,$4)',
      [doc.id,doc.version,doc.sha256,doc.text]);
    await c.query('INSERT INTO notice_research.proposals VALUES($1,$2,$3,$4,$5,$6,$7)',
      [doc.id,doc.version,doc.sha256,checked.value,checked.quote,
        checked.span?.byte_start??null,checked.span?.byte_end??null]);
    await c.query(`INSERT INTO notice_research.heads VALUES($1,$2,$3,$4)
      ON CONFLICT(case_id) DO UPDATE SET version=excluded.version,digest=excluded.digest`,
    [doc.id,doc.version,doc.sha256,author]);
  });
  return p;
}
async function confirm(p,reviewer) {
  return transaction(async c=>{
    const {rows:[h]}=await c.query('SELECT * FROM notice_research.heads WHERE case_id=$1 FOR UPDATE',[p.source.id]);
    if(!h||h.version!==p.source.version||h.digest!==p.source.sha256||h.author_id===reviewer)
      return 'HOLD';
    const {rows:[stored]}=await c.query(`SELECT * FROM notice_research.proposals
      WHERE case_id=$1 AND version=$2`,[p.source.id,p.source.version]);
    if(!stored||stored.value==='UNKNOWN'||stored.value!==p.value||stored.quote!==p.quote||
      stored.start_byte!==p.span?.byte_start||stored.end_byte!==p.span?.byte_end)return 'HOLD';
    const r=await c.query(`INSERT INTO notice_research.reviews VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(case_id,version) DO NOTHING`,
    [p.source.id,p.source.version,reviewer,h.author_id,p.value,h.digest]);
    return r.rowCount===1?'REVIEWED_FICTIONAL_FACT':'ALREADY_REVIEWED';
  });
}
async function state(id) {
  const {rows:[r]}=await q(`SELECT h.version, r.reviewer_id FROM notice_research.heads h
      LEFT JOIN notice_research.reviews r ON h.case_id=r.case_id AND h.version=r.version
      WHERE h.case_id=$1`,[id]);
  return r.reviewer_id?'REVIEWED_FICTIONAL_FACT':'HOLD';
}
  async function inspect(caseId) {
    try {
      return {status:await state(caseId),source:'LOCAL_DATABASE'};
    } catch {
      return {status:'HOLD',reason:'REVIEW_STORE_UNAVAILABLE',source:'NO_VERIFIED_RESULT'};
    }
  }
  return {stage,confirm,state,inspect};
}
