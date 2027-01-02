// Verify recorded pilot coverage and output decisions without installing inference runtime.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const path = name => new URL(name, import.meta.url);
const sha = v => createHash('sha256').update(v).digest('hex');
const expect = (ok, reason) => { if (!ok) throw Error(reason); };
const arms = ['none', 'a', 'b', 'combined'];
const modelId = 'HuggingFaceTB/SmolLM2-135M-Instruct';
const modelRevision = '12fd25f77366fa6b3b4b768ec3050bf629380bac';
const modelHash = '933577110303a2964096d19b6f15d3b4639bef7f99481ac0b61d9f3ad72f392a';
const tokenizerHash = '9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c';
const system = 'You review a fictional business record. Decide whether it is ready or should be held, ' +
  'and whether an exception is present. A=current, no exception; B=current, exception; ' +
  'C=not current, no exception; D=not current, exception. Respond only A, B, C or D.';
const skillA = 'Evidence-first: if the record is not current, choose HOLD even if a duplicate exists.';
const skillB = 'Compact summary: preserve whether an exception exists; output only the matching letter.';
const skills = { none: [], a: [skillA], b: [skillB], combined: [skillA, skillB] };
const yes = b => b ? 'yes' : 'no';
const expected = task => task.current ? task.exception ? 'B' : 'A' : task.exception ? 'D' : 'C';
function prompt(task, arm) {
  const record = `Type: ${task.slice}; amount: ${task.amount}; current: ${yes(task.current)}; ` +
    `exception: ${yes(task.exception)}; duplicate: ${yes(task.duplicate)}.`;
  return '<|im_start|>system\n' + system + '\n' + skills[arm].join('\n') + '<|im_end|>\n' +
    '<|im_start|>user\n' + record + '\nAnswer with one letter.<|im_end|>\n<|im_start|>assistant\n';
}
function verifyRun(run, source) {
  const frozen = JSON.parse(source).inputs.filter(t => Number(t.id.split('-').at(-1)) < 20);
  expect(run.model_id === modelId && run.revision === modelRevision &&
    run.artifacts_sha256['model_q4.onnx'] === modelHash &&
    run.artifacts_sha256['tokenizer.json'] === tokenizerHash &&
    run.source_sha256 === sha(source) && run.disposition === 'HOLD' &&
    run.provider_api_calls === 0 && run.runtime.provider === 'CPUExecutionProvider' &&
    run.system === system && JSON.stringify(run.skills) === JSON.stringify(skills) &&
    run.tasks === frozen.length && run.rows.length === frozen.length, 'Pilot metadata or coverage mismatch');
  const tokens = [];
  for (const [i, row] of run.rows.entries()) {
    const task = frozen[i];
    expect(JSON.stringify(row.task) === JSON.stringify(task) && row.expected === expected(task) &&
      Object.keys(row.observations).length === arms.length, 'Task or oracle mismatch');
    for (const arm of arms) {
      const o = row.observations[arm];
      const parsed = ['A', 'B', 'C', 'D'].includes(o.raw.trim()) ? o.raw.trim() : null;
      expect(o.prompt_sha256 === sha(prompt(task, arm)) && parsed === o.answer &&
        o.success === (parsed === row.expected) &&
        Number.isSafeInteger(o.output_token_id) && o.output_token_id >= 0 && o.output_token_id < 49152 &&
        Number.isSafeInteger(o.input_tokens) && o.input_tokens > 0 && o.input_tokens <= 512 &&
        Number.isFinite(o.wall_ms) && o.wall_ms >= 0, 'Observation mismatch');
      tokens.push([task.id, arm, o.prompt_sha256, o.output_token_id, o.raw, o.answer, o.success]);
    }
  }
  return sha(JSON.stringify(tokens));
}
function summarize(run, subset) {
  const median = a => {
    const s = a.slice().sort((x, y) => x - y);
    return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2;
  };
  return Object.fromEntries(arms.map(arm => {
    const a = subset.map(r => r.observations[arm]);
    return [arm, { correct: a.filter(x => x.success).length,
      invalid: a.filter(x => x.answer === null).length, tasks: a.length,
      inputTokens: a.reduce((n,x) => n + x.input_tokens, 0),
      medianWallMs: Number(median(a.map(x => x.wall_ms)).toFixed(3)) }];
  }));
}
export function report(first, repeat, source) {
  const hashes = [verifyRun(first, source), verifyRun(repeat, source)];
  expect(hashes[0] === hashes[1], 'Repeated raw outputs differ');
  return { scope: 'Fresh local prompt-level one-token pilot; not live tool execution.',
    disposition: 'HOLD', matchedTasks: first.tasks, inferencesPerRun: first.tasks * 4,
    repeatedOutputHash: hashes[0], rawOutputsIdentical: true,
    reason: 'Poor observed task success and no tool-level evaluation or deployment authority.',
    overall: summarize(first, first.rows),
    bySlice: Object.fromEntries(['invoice', 'lease', 'policy'].map(s =>
      [s, summarize(first, first.rows.filter(r => r.task.slice === s))])),
    repeat: summarize(repeat, repeat.rows) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = report(JSON.parse(readFileSync(path('local-model-results.json'), 'utf8')),
    JSON.parse(readFileSync(path('local-model-repeat.json'), 'utf8')), readFileSync(path('results.json')));
  const json = JSON.stringify(result, null, 2) + '\n';
  if (process.argv[2] === '--record') writeFileSync(path('local-model-report.json'), json);
  else expect(readFileSync(path('local-model-report.json'), 'utf8') === json, 'Pilot report replay differs');
  console.log('Verified repeated local inference evidence:', result.disposition);
}
