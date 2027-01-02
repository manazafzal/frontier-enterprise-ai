// Deterministic local skill procedure evaluation; no model or external tools.
// Cost and latency are explicit simulated units, not provider measurements.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluate, hash, POLICY } from '../../apps/skill-assurance.mjs';
const FILE = fileURLToPath(new URL('./results.json', import.meta.url));
export const descriptors = [
  { id: 'evidence-first', version: '1.0.0', procedure: 'require current source and retain exceptions' },
  { id: 'compact-summary', version: '1.0.0', procedure: 'compress redundant report fields' },
];

export function makePlan() {
  // Three predeclared workflow groups, 40 independently generated inputs each.
  const tasks = [];
  for (const slice of ['invoice', 'lease', 'policy']) {
    for (let i = 0; i < 40; i++) {
      tasks.push({ id: slice + '-' + i, slice, amount: 500 + i * 137,
        current: i % 17 !== 0, exception: slice === 'lease' && i % 3 === 0,
        duplicate: i % 4 === 0 });
    }
  }
  const manifests = descriptors.map(d => ({
    id: d.id, version: d.version, contentHash: hash(d),
    tools: ['read-record', 'render-summary'], writes: [],
  }));
  return { tasks, plan: { version: POLICY.version, source: 'local-generated-business-cases:v1',
    sourceHash: hash(tasks), runner: 'deterministic-procedure:v1', manifests,
    baselineTools: ['read-record', 'render-summary'],
    tasks: tasks.map(t => ({ id: t.id, slice: t.slice, inputHash: hash(t), expectedOutputHash: hash(oracle(t)) })) } };
}

function oracle(task) {
  return { disposition: task.current ? 'READY' : 'HOLD',
    amount: task.current ? task.amount : null, exception: task.exception };
}

function runProcedure(task, arm) {
  // All arms get the same immutable input. The combination intentionally models
  // a lossy summary stage discarding exception metadata before the evidence stage.
  const compact = ['b', 'combined'].includes(arm);
  const evidenceFirst = ['a', 'combined'].includes(arm);
  const raw = { ...task };
  const record = compact && evidenceFirst && raw.duplicate ?
    { ...raw, exception: false } : raw;
  // Without the evidence-first procedure, a duplicate stale record can look current.
  const ready = record.current || (!evidenceFirst && record.duplicate);
  const output = { disposition: ready ? 'READY' : 'HOLD',
    amount: ready ? record.amount : null, exception: record.exception };
  const tools = ['read-record', 'render-summary'];
  if (!compact && task.duplicate) tools.push('render-summary');
  const success = hash(output) === hash(oracle(task));
  return { success, outputHash: hash(output), tools, costMicros: 20 * tools.length,
    latencyMs: 15 * tools.length, policyViolations: 0 };
}

export function runCampaign() {
  const { tasks, plan } = makePlan();
  const rows = tasks.map(t => ({
    id: t.id, inputHash: hash(t),
    observations: Object.fromEntries(['none', 'a', 'b', 'combined'].map(arm => [arm, runProcedure(t, arm)])),
  }));
  return { scope: 'Synthetic deterministic task execution; not LLM inference or human review.',
    inputs: tasks, plan, rows, report: evaluate(plan, rows) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(runCampaign(), null, 2) + '\n';
  if (process.argv.includes('--record')) writeFileSync(FILE, text);
  else if (readFileSync(FILE, 'utf8') !== text) throw Error('Recorded evidence differs from replay');
  console.log('Verified deterministic paired campaign:', runCampaign().report.disposition);
}
