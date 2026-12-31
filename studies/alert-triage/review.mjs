// Release Gate remains authoritative. A diagnostic can add a block, never a pass.
import {readFileSync} from 'node:fs';
import {run,exactLower} from '../../apps/release-gate-review.mjs';
const study=JSON.parse(readFileSync(new URL('./result.json',import.meta.url)));
const history=JSON.parse(readFileSync(new URL('./replay.json',import.meta.url)));
const rows=study.rows.map(({id,group,truth,baseline,candidate})=>({id,slice:group,truth,baseline,candidate}));
const gate=await run({mode:'paired',expectedPairsBySlice:{standard:30,priority:30},rows});
if (study.chosen.name!==history.chosen.name || history.chosen.cutoff!==study.chosen.cutoff)
  throw Error('Model lock mismatch');
function inspect(batch,n) {
  if(batch.length!==n || new Set(batch.map(r=>r.id)).size!==n ||
   !Number.isFinite(study.chosen.cutoff) || batch.some(r =>
    ![0,1].includes(r.truth) || !Number.isFinite(r.score) ||
    Number(r.score>=study.chosen.cutoff)!==r.candidate)) throw Error('Inconsistent replay');
  const positives=batch.filter(x=>x.truth===1);
  if(!positives.length || positives.length===n)throw Error('Both classes required');
  const ceiling=Math.min(...positives.map(r=>r.score));
  function measure(cutoff) {
    const caught=positives.filter(x=>x.score>=cutoff).length;
    const falseAlarms=batch.filter(x=>!x.truth&&x.score>=cutoff).length;
    return {caught,alerts:positives.length,falseAlarms,correct:n-positives.length+caught-falseAlarms,n};
  }
  const locked=measure(study.chosen.cutoff);
  return {locked,individualRecallLower95:exactLower(locked.caught,positives.length,0.05),
    hindsightFullRecall:measure(ceiling),hindsightCutoff:ceiling,
    zeroErrorsObserved:locked.correct===n};
}
console.log(JSON.stringify({
  scope:'Historical and development results only. Hindsight depends on known labels.',
  development:inspect(study.rows,60),original:inspect(history.original.rows,120),
  repeat:inspect(history.repeat.rows,240),pooledHistory:inspect([...history.original.rows,...history.repeat.rows],360),
  pairedDevelopmentDecision:gate.decision,pairedDevelopmentReason:gate.summary,
  release:'BLOCK',reason:'No untouched, independent confirmation set.'
},null,2));
