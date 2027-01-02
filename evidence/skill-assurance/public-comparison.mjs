// Re-analysis of audited public SkillsBench v1.1 trial metadata, not new inference.
// No skill packages, model credentials, tools, or external code are executed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const local = name => fileURLToPath(new URL(name, import.meta.url));
export const SOURCE = Object.freeze({
  dataset: 'benchflow/skillsbench-leaderboard',
  revision: 'f104580363a9642563593c475620196ecd36687d',
  path: 'analysis/skillsbench/v1.1/official-selected/selected_runs.jsonl',
  sha256: '54dbaff8fd8aae8a191dd734bcf8e9c8d088fb38d92e94088cc5453fd429205e',
  license: 'Apache-2.0',
  rosterTasks: 87,
  trialsPerMode: 3,
});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (ok, reason) => { if (!ok) throw Error(reason); };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const rounded = n => Number(n.toFixed(6));
export function project(raw) {
  check(sha(raw) === SOURCE.sha256, 'Source bytes do not match the pinned public snapshot');
  return raw.toString('utf8').trimEnd().split('\n').map(line => {
    const r = JSON.parse(line);
    check(r.dataset === 'skillsbench' && r.version === 'v1.1', 'Wrong benchmark');
    return { model: r.model, harness: r.agent_group.replace(/-(no-skills|with-skills)__.*/, ''),
      task: r.task, mode: r.mode, trial: r.trial_id, audit: r.audit_action, timeout: r.timeout,
      passed: r.passed, tokens: r.tokens, seconds: r.timing_total_s };
  });
}
export function analyze(rows) {
  check(Array.isArray(rows) && rows.length === 1138, 'Unexpected source projection size');
  const seen = new Set(), groups = new Map();
  let kept = 0;
  for (const r of rows) {
    const key = JSON.stringify([r.model, r.harness, r.task, r.mode, r.trial]);
    check(!seen.has(key) && ['with', 'without'].includes(r.mode) &&
      ['keep', 'exclude_or_rerun', 'manual_review'].includes(r.audit) &&
      typeof r.passed === 'boolean' && typeof r.timeout === 'boolean' &&
      Number.isSafeInteger(r.tokens) && r.tokens >= 0 &&
      Number.isFinite(r.seconds) && r.seconds >= 0, 'Invalid or duplicate public row');
    seen.add(key);
    const config = r.model + '/' + r.harness;
    if (!groups.has(config)) groups.set(config, new Map());
    const tasks = groups.get(config);
    if (!tasks.has(r.task)) tasks.set(r.task, { with: [], without: [] });
    if (r.audit === 'keep' && !r.timeout) {
      tasks.get(r.task)[r.mode].push(r);
      kept++;
    }
  }
  const configs = [];
  for (const [config, tasks] of [...groups].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const complete = [];
    const incomplete = [];
    for (const [task, t] of tasks) {
      const n = { with: t.with.length, without: t.without.length };
      if (n.with !== SOURCE.trialsPerMode || n.without !== SOURCE.trialsPerMode) {
        incomplete.push({ task, kept: n });
        continue;
      }
      const sample = mode => ({
        successes: t[mode].filter(r => r.passed).length,
        tokens: mean(t[mode].map(r => r.tokens)),
        seconds: mean(t[mode].map(r => r.seconds)),
      });
      const a = sample('with'), b = sample('without');
      complete.push({ task, with: a, without: b, successDelta: (a.successes - b.successes) / 3 });
    }
    complete.sort((a, b) => a.task.localeCompare(b.task, 'en'));
    incomplete.sort((a, b) => a.task.localeCompare(b.task, 'en'));
    const stat = complete.length ? {
      withoutSuccess: rounded(mean(complete.map(t => t.without.successes / 3))),
      withSuccess: rounded(mean(complete.map(t => t.with.successes / 3))),
      delta: rounded(mean(complete.map(t => t.successDelta))),
      improvedTasks: complete.filter(t => t.successDelta > 0).length,
      regressedTasks: complete.filter(t => t.successDelta < 0).length,
      tiedTasks: complete.filter(t => t.successDelta === 0).length,
      tokenRatio: rounded(mean(complete.map(t => t.with.tokens)) / mean(complete.map(t => t.without.tokens))),
      timeRatio: rounded(mean(complete.map(t => t.with.seconds)) / mean(complete.map(t => t.without.seconds))),
    } : null;
    configs.push({ config, coveredTasks: tasks.size, completeTasks: complete.length,
      missingOrIncompleteTasks: SOURCE.rosterTasks - complete.length, stat, complete, incomplete });
  }
  return { source: SOURCE, rows: rows.length, auditKept: kept, excludedOrUnresolved: rows.length - kept,
    method: 'Three audit-kept non-timeout trials per mode per task; task-macro means; no matched seed claim.',
    disposition: 'HOLD',
    reason: 'Subset of published trials; no pinned skill composition, authorization or policy telemetry.',
    scope: 'Independent descriptive re-analysis of published evidence; not a fresh model benchmark.',
    configs };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const snapshot = local('./public-trials.json'), report = local('./public-results.json');
  if (process.argv[2] === '--import') {
    const rows = project(readFileSync(process.argv[3]));
    writeFileSync(snapshot, JSON.stringify(rows) + '\n');
    writeFileSync(report, JSON.stringify(analyze(rows), null, 2) + '\n');
  } else {
    const rows = JSON.parse(readFileSync(snapshot, 'utf8'));
    check(readFileSync(report, 'utf8') === JSON.stringify(analyze(rows), null, 2) + '\n',
      'Public analysis replay differs');
  }
  console.log('Verified public SkillsBench descriptive re-analysis.');
}
