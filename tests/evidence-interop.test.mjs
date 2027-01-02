import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeEvidence, verifyEnvelope } from '../apps/evidence-interop.mjs';

const dir = new URL('../evidence/interop-evidence/fixtures/', import.meta.url);
const nvidiaBytes = readFileSync(new URL('nvidia-canonical-shaped.json', dir));
const benchBytes = readFileSync(new URL('skillsbench-shaped.jsonl', dir));
const encode = value => Buffer.from(JSON.stringify(value));
const nvidia = bytes => normalizeEvidence('nvidia-tier3', bytes);
const bench = bytes => normalizeEvidence('skillsbench-selected', bytes);
const sourceHash = bytes => createHash('sha256').update(bytes).digest('hex');

test('SkillsBench audit state and known zero are independent from missing data', () => {
  const envelope = bench(benchBytes);
  assert.deepEqual(envelope.summary.stateCounts,
    { OBSERVED: 2, EXECUTION_ERROR: 1, NOT_RUN: 0, EXCLUDED: 1, UNKNOWN: 2 });
  assert.deepEqual(envelope.records.map(x => x.outcome), ['PASS', 'FAIL', null, null, null, null]);
  assert.equal(envelope.records[1].resources.tokens, 0);
  assert.equal(envelope.records[5].resources.tokens, null);
  assert.equal(envelope.records[4].reason, 'timeout');
  assert.equal(envelope.summary.completeEqualObservedArms, 1);
  assert.equal(envelope.releaseAuthority, 'HOLD');
});

test('NVIDIA failed arm is not confused with a zero-scored failed task', () => {
  const result = nvidia(nvidiaBytes);
  assert.equal(result.source.executionStatus, 'failed');
  assert.equal(result.summary.nativeCoverageComplete, false);
  assert.equal(result.records[0].nativeScore, 0);
  assert.equal(result.records[0].outcome, 'FAIL');
  assert.equal(result.records[0].resources.tokens, 110);
  assert.equal(result.records[0].resources.seconds, 0);
  assert.equal(result.records[1].outcome, 'PASS');
  assert.equal(result.records[1].resources.tokens, null);
  assert.equal(result.records[2].state, 'EXECUTION_ERROR');
  assert.equal(result.records[2].outcome, null);
  assert.equal(result.coverage[1].scored, 0);
  assert.equal(result.coverage[1].expected, 2);
  assert.equal(result.coverage[2].sourceStatus, 'skipped');
});

test('an incomplete arm and a diagnostic trial cannot become a pass', () => {
  const fixture = JSON.parse(nvidiaBytes);
  fixture.agents['example-agent'].conditions.with_skill.scored_attempts = 1;
  fixture.agents['example-agent'].trials[0].overall = 1;
  fixture.agents['example-agent'].trials[0].attempt_verdict.passed = true;
  assert.equal(nvidia(encode(fixture)).records[0].outcome, null);
  fixture.agents['example-agent'].conditions.with_skill.scored_attempts = 2;
  fixture.agents['example-agent'].trials[0].diagnostic_only = true;
  assert.equal(nvidia(encode(fixture)).records[0].outcome, null);
});

test('duplicate and mismatched identities are refused', () => {
  assert.throws(() => bench(Buffer.concat([benchBytes, benchBytes])), /duplicate_attempt/);
  const bad = JSON.parse(benchBytes.toString().split('\n')[0]);
  bad.mode = 'without';
  assert.throws(() => bench(encode(bad)), /agent_group_condition_mismatch/);
  const fixture = JSON.parse(nvidiaBytes);
  fixture.agents['example-agent'].trials.push(fixture.agents['example-agent'].trials[0]);
  assert.throws(() => nvidia(encode(fixture)), /duplicate_attempt/);
});

test('invalid source/version/measurement or excessive bytes fail closed', () => {
  assert.throws(() => bench(Buffer.from('{')), /invalid_json/);
  assert.throws(() => bench(Buffer.from([255])), /invalid_utf8/);
  assert.throws(() => bench(Buffer.alloc(8 * 1024 * 1024 + 1)), /invalid_source_size/);
  const fixture = JSON.parse(nvidiaBytes);
  fixture.schema_version = '9.9';
  assert.throws(() => nvidia(encode(fixture)), /unsupported_nvidia_schema/);
  fixture.schema_version = '2.0';
  fixture.agents['example-agent'].conditions.with_skill.scored_attempts = 3;
  assert.throws(() => nvidia(encode(fixture)), /invalid_coverage/);
});

test('exact original bytes and normalized envelope both have replayable digests', () => {
  const opts = { expectedSha256: sourceHash(benchBytes) };
  const result = normalizeEvidence('skillsbench-selected', benchBytes, opts);
  assert.equal(result.source.matchedExpectedDigest, true);
  assert.equal(result.source.sha256, opts.expectedSha256);
  assert.equal(verifyEnvelope(result, 'skillsbench-selected', benchBytes, opts), true);
  const modified = structuredClone(result);
  modified.records[0].outcome = 'FAIL';
  assert.equal(verifyEnvelope(modified, 'skillsbench-selected', benchBytes, opts), false);
  assert.throws(() => normalizeEvidence('skillsbench-selected', Buffer.concat([benchBytes, Buffer.from('\n')]),
    opts), /source_hash_mismatch/);
});

test('native metrics retain distinct scopes and raw free-text is not exported', () => {
  const fixture = JSON.parse(nvidiaBytes);
  fixture.execution_errors = ['fixture private diagnostic'];
  fixture.agents['example-agent'].trials[0].notes = 'fixture private notes';
  const envelope = nvidia(encode(fixture));
  assert.equal(envelope.records[0].resources.timeScope, 'nvidia_agent_phase_seconds');
  assert.equal(bench(benchBytes).records[0].resources.timeScope, 'skillsbench_timing_total_s');
  assert(!JSON.stringify(envelope).includes('fixture private'));
});

test('skipped advisory runs retain no fabricated observations or authority', () => {
  const envelope = nvidia(encode({ schema_version: '2.0', execution_status: 'skipped', agents: {} }));
  assert.equal(envelope.summary.records, 0);
  assert.equal(envelope.summary.nativeCoverageComplete, false);
  assert.equal(envelope.releaseAuthority, 'HOLD');
});

test('same harness and model on different backends remain separate cohorts', () => {
  const row = JSON.parse(benchBytes.toString().split('\n')[0]);
  const other = { ...row, mode: 'without',
    agent_group: 'fixture-harness-no-skills__different-backend', trial_id: 'different' };
  const result = bench(Buffer.from(JSON.stringify(row) + '\n' + JSON.stringify(other)));
  assert.equal(result.summary.taskAgentModelCohorts, 2);
  assert.equal(result.summary.bothArmsObserved, 0);
});

test('NVIDIA successful-looking arm with execution errors does not pass', () => {
  const fixture = JSON.parse(nvidiaBytes);
  fixture.agents['example-agent'].conditions.with_skill.execution_errors = ['fixture error'];
  const result = nvidia(encode(fixture));
  assert.equal(result.records[1].state, 'EXECUTION_ERROR');
  assert.equal(result.records[1].outcome, null);
  assert.equal(result.coverage[0].complete, false);
});

test('default fixture replay produces one valid JSON document with explicit synthetic scope', () => {
  const cli = fileURLToPath(new URL('../evidence/interop-evidence/replay.mjs', import.meta.url));
  const fixtureReport = JSON.parse(execFileSync(process.execPath, [cli], { encoding: 'utf8' }));
  assert.equal(fixtureReport.scope, 'synthetic format controls only; not live evaluations');
  assert.equal(fixtureReport.fixtures.length, 2);
  assert.equal(fixtureReport.releaseAuthority, 'HOLD');
  assert(fixtureReport.fixtures.every(item => item.result.releaseAuthority === 'HOLD'));
});
