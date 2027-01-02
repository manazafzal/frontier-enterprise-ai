// Read-only adapters for retained evaluation evidence; no network, model or tool execution.
import { createHash } from 'node:crypto';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_RECORDS = 10000;
const STATES = ['OBSERVED', 'EXECUTION_ERROR', 'NOT_RUN', 'EXCLUDED', 'UNKNOWN'];
const hex = /^[0-9a-f]{64}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const number = value => Number.isFinite(value) && value >= 0;
const score = value => number(value) && value <= 1;
const check = (condition, code) => { if (!condition) throw new Error(code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function label(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 &&
    !/[\u0000-\u001f\u007f]/.test(value);
}
function id(value) {
  check(label(value) || Number.isSafeInteger(value), 'invalid_identity');
  return String(value);
}
function optionalLabel(value) { return label(value) ? value : null; }
function assertion(value) { return typeof value === 'boolean' ? value : null; }
function maybe(value, predicate) { return predicate(value) ? value : null; }
function nullable(value, predicate, error) {
  check(value === undefined || value === null || predicate(value), error);
  return maybe(value, predicate);
}
function json(text) {
  try { return JSON.parse(text); } catch { throw new Error('invalid_json'); }
}
function readBytes(bytes, expectedSha256) {
  check(bytes instanceof Uint8Array && bytes.byteLength > 0 &&
    bytes.byteLength <= MAX_BYTES, 'invalid_source_size');
  const hash = sha(bytes);
  check(expectedSha256 == null || (hex.test(expectedSha256) && hash === expectedSha256),
    'source_hash_mismatch');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {
    throw new Error('invalid_utf8');
  }
  return { text, hash, bytes: bytes.byteLength, matchedExpectedDigest: expectedSha256 != null };
}

function classification({ audit, timeout, passed }) {
  if (timeout === true) return ['EXECUTION_ERROR', 'timeout'];
  if (audit === 'exclude_or_rerun') return ['EXCLUDED', 'audit_excluded'];
  if (audit === 'manual_review') return ['UNKNOWN', 'audit_manual_review'];
  if (audit !== 'keep' || timeout !== false || passed === null) return ['UNKNOWN', 'incomplete_evidence'];
  return ['OBSERVED', 'audit_kept'];
}

function skillsbench(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  check(lines.length <= MAX_RECORDS, 'record_limit');
  const records = lines.map((line, i) => {
    const row = json(line);
    check(object(row) && row.dataset === 'skillsbench' && row.version === 'v1.1',
      'unsupported_skillsbench_version');
    check(['with', 'without'].includes(row.mode), 'invalid_condition');
    const group = id(row.agent_group);
    const marker = row.mode === 'with' ? '-with-skills__' : '-no-skills__';
    check(group.includes(marker), 'agent_group_condition_mismatch');
    const [harness, backend] = group.split(marker);
    check(label(harness) && label(backend), 'invalid_runner_identity');
    const passed = nullable(row.passed, value => typeof value === 'boolean', 'invalid_pass');
    const timeout = nullable(row.timeout, value => typeof value === 'boolean', 'invalid_timeout');
    const audit = nullable(row.audit_action,
      value => ['keep', 'exclude_or_rerun', 'manual_review'].includes(value), 'invalid_audit');
    const [state, reason] = classification({ audit, timeout, passed });
    return {
      pointer: `line:${i + 1}`, agent: id(harness), runner: `${harness}__${backend}`,
      model: id(row.model),
      task: id(row.task), attempt: id(row.trial_id), condition: row.mode,
      state, reason, outcome: state === 'OBSERVED' ? (passed ? 'PASS' : 'FAIL') : null,
      nativeScore: nullable(row.reward, score, 'invalid_reward'), nativePass: passed,
      resources: { tokens: nullable(row.tokens, count, 'invalid_tokens'),
        seconds: nullable(row.timing_total_s, number, 'invalid_seconds'),
        timeScope: 'skillsbench_timing_total_s', tokenScope: 'skillsbench_published_tokens' },
    };
  });
  return { version: 'v1.1', evaluatorVersion: null, datasetDigest: null,
    scorePolicy: 'skillsbench-selected-published-verdict',
    sourceExecutionStatus: null, coverage: null, records };
}

function nativeState(condition, valid) {
  if (condition?.execution_status === 'failed' ||
      (Array.isArray(condition?.execution_errors) && condition.execution_errors.length > 0)) {
    return ['EXECUTION_ERROR', 'condition_failed'];
  }
  if (condition?.execution_status === 'skipped' || condition?.execution_status === 'not_run') {
    return ['NOT_RUN', 'condition_not_run'];
  }
  if (condition?.execution_status !== 'succeeded' || !count(condition.expected_attempts) ||
      condition.expected_attempts === 0 || condition.scored_attempts !== condition.expected_attempts || !valid) {
    return ['UNKNOWN', 'unscored_or_incomplete'];
  }
  return ['OBSERVED', 'scored_attempt'];
}

function nvidiaTrial(trial, condition, identity, pointer) {
  check(object(trial), 'invalid_trial');
  const overall = nullable(trial.overall, score, 'invalid_overall');
  const passed = assertion(trial.attempt_verdict?.passed);
  const isDiagnostic = trial.diagnostic_only === true || trial.scored === false;
  const [state, reason] = nativeState(condition, !isDiagnostic && identity.model !== null &&
    overall !== null && passed !== null);
  const tokens = trial.tokens;
  let totalTokens = null;
  if (object(tokens) && count(tokens.prompt) && count(tokens.completion) &&
      !trial.invalid_token_counters?.length && count(tokens.prompt + tokens.completion)) {
    totalTokens = tokens.prompt + tokens.completion;
  }
  return {
    pointer, ...identity, task: id(trial.entry_id), attempt: id(trial.trial_id),
    state, reason, outcome: state === 'OBSERVED' ? (passed ? 'PASS' : 'FAIL') : null,
    nativeScore: overall, nativePass: passed,
    resources: { tokens: totalTokens, seconds: nullable(trial.agent_seconds, number, 'invalid_seconds'),
      timeScope: 'nvidia_agent_phase_seconds', tokenScope: 'nvidia_prompt_plus_completion' },
  };
}

function nvidia(text) {
  const payload = json(text);
  check(object(payload) && payload.schema_version === '2.0' &&
    object(payload.agents), 'unsupported_nvidia_schema');
  check(['succeeded', 'failed', 'skipped', 'unknown'].includes(payload.execution_status),
    'invalid_execution_status');
  const coverage = [], records = [];
  check(Object.keys(payload.agents).length <= 64, 'agent_limit');
  for (const [agentName, agent] of Object.entries(payload.agents)) {
    check(object(agent) && id(agentName) === agentName, 'invalid_agent');
    for (const [arm, rawKey, trialKey] of [
      ['with', 'with_skill', 'trials'], ['without', 'without_skill', 'trials_baseline'],
    ]) {
      const condition = object(agent.conditions?.[rawKey]) ? agent.conditions[rawKey] : null;
      const trialList = agent[trialKey] ?? [];
      check(Array.isArray(trialList) && records.length + trialList.length <= MAX_RECORDS,
        'record_limit_or_invalid_trials');
      const expected = nullable(condition?.expected_attempts, count, 'invalid_expected');
      const scored = nullable(condition?.scored_attempts, count, 'invalid_scored');
      check(expected === null || scored === null || scored <= expected, 'invalid_coverage');
      const rawStatus = condition?.execution_status;
      check(rawStatus == null ||
        ['succeeded', 'failed', 'skipped', 'unknown', 'not_run'].includes(rawStatus),
        'invalid_condition_status');
      const identity = { agent: agentName, runner: agentName,
        model: optionalLabel(agent.model), condition: arm };
      coverage.push({ ...identity, expected, scored, retainedTrials: trialList.length,
        sourceStatus: rawStatus ?? 'unknown',
        complete: rawStatus === 'succeeded' && expected !== null && expected > 0 &&
          scored === expected && trialList.length === expected &&
          !condition.execution_errors?.length });
      for (let i = 0; i < trialList.length; i++) {
        const escapedAgent = agentName.replaceAll('~', '~0').replaceAll('/', '~1');
        records.push(nvidiaTrial(trialList[i], condition, identity,
          `/agents/${escapedAgent}/${trialKey}/${i}`));
      }
    }
  }
  return { version: payload.schema_version, evaluatorVersion: optionalLabel(payload.evaluator_version),
    datasetDigest: optionalLabel(payload.dataset_digest), scorePolicy: optionalLabel(payload.score_policy),
    sourceExecutionStatus: payload.execution_status,
    coverage, records };
}

function summarize(parsed) {
  const stateCounts = Object.fromEntries(STATES.map(value => [value, 0]));
  const groups = new Map(), seen = new Set();
  for (const record of parsed.records) {
    const key = JSON.stringify([record.runner, record.model, record.task, record.attempt, record.condition]);
    check(!seen.has(key), 'duplicate_attempt');
    seen.add(key);
    stateCounts[record.state]++;
    const groupKey = JSON.stringify([record.runner, record.model, record.task]);
    const arms = groups.get(groupKey) ?? { with: 0, without: 0, observedWith: 0, observedWithout: 0 };
    arms[record.condition]++;
    if (record.state === 'OBSERVED') arms[record.condition === 'with' ? 'observedWith' : 'observedWithout']++;
    groups.set(groupKey, arms);
  }
  const cohorts = [...groups.values()];
  return { records: parsed.records.length, stateCounts, taskAgentModelCohorts: cohorts.length,
    bothArmsObserved: cohorts.filter(x => x.observedWith && x.observedWithout).length,
    completeEqualObservedArms: cohorts.filter(x => x.with > 0 && x.with === x.without &&
      x.with === x.observedWith && x.without === x.observedWithout).length,
    nativeCoverageComplete: parsed.coverage == null ? null :
      parsed.coverage.length > 0 && parsed.coverage.every(item => item.complete) };
}

export function normalizeEvidence(format, bytes, { expectedSha256 } = {}) {
  check(['nvidia-tier3', 'skillsbench-selected'].includes(format), 'unsupported_format');
  const source = readBytes(bytes, expectedSha256);
  const parsed = format === 'nvidia-tier3' ? nvidia(source.text) : skillsbench(source.text);
  const summary = summarize(parsed);
  const envelope = {
    schemaVersion: 'frontier-eval-evidence-v1',
    source: { format, version: parsed.version, evaluatorVersion: parsed.evaluatorVersion,
      sha256: source.hash, bytes: source.bytes, matchedExpectedDigest: source.matchedExpectedDigest,
      datasetDigest: parsed.datasetDigest, scorePolicy: parsed.scorePolicy,
      executionStatus: parsed.sourceExecutionStatus },
    scope: 'retained source evidence; not new inference; not independently authenticated',
    releaseAuthority: 'HOLD',
    reason: 'Source identity, native grading policies and runtime authority are not interchangeable.',
    coverage: parsed.coverage, summary, records: parsed.records,
  };
  return { ...envelope, envelopeSha256: sha(Buffer.from(JSON.stringify(envelope))) };
}

export function verifyEnvelope(envelope, format, bytes, options = {}) {
  const actual = normalizeEvidence(format, bytes, options);
  return JSON.stringify(envelope) === JSON.stringify(actual);
}
