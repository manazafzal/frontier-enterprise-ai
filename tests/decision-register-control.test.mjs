import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CASES } from '../web/decision-register/register.mjs';
import { enterpriseTransition } from '../register-server/control.mjs';
import { appendEvent, transition, verifyHistory } from '../register-server/policy.mjs';
import { buildPublicScopeEnvelope } from '../studies/decision-register-v3/edge/control.mjs';
import { sha } from '../studies/decision-register-v3/edge/facts.mjs';

const author = { id: 'author', workspace: 'fictional-a', roles: ['author'] };
const reviewer = { id: 'reviewer', workspace: 'fictional-a', roles: ['reviewer'] };
const at = '2026-12-30T00:00:00.000Z';
const id = '00000000-0000-4000-8000-000000000001';
const assumptions = CASES[0].assumptions;
const policyVersions = { vendor: 'vendor-v1', data: 'data-v1', rules: 'rules-v1' };
const observation = { used: 0, reviewerIds: ['reviewer'] };
const input = { caseId: 'individual-lease', assumptions, policyVersions };

test('named cases regenerate exact recorded hashes and verified event chain excerpts', () => {
  const script = fileURLToPath(
    new URL('../scripts/decision-register-control-evidence.mjs', import.meta.url),
  );
  assert.match(
    execFileSync(process.execPath, [script, '--verify'], { encoding: 'utf8' }),
    /Named cases: 7/,
  );
});

test('legacy history remains verifiable but current approval requires re-open and review', () => {
  const events = [];
  let record;
  for (const [action, body, actor] of [
    ['create', input, author],
    ['submit', { expectedVersion: 1 }, author],
    ['review', { expectedVersion: 2, decision: 'APPROVE' }, reviewer],
  ]) {
    const t = transition(action, record, body, actor, at, id);
    const event = appendEvent(t.record, t.eventType, actor, at, record?.headHash ?? null);
    events.push(event);
    record = { ...t.record, headHash: event.hash };
  }
  assert.ok(verifyHistory(record, events));
  assert.throws(
    () =>
      enterpriseTransition(
        'publish',
        record,
        { expectedVersion: 3 },
        author,
        at,
        id,
        observation,
      ),
    { code: 'REOPEN_REQUIRED' },
  );
  const upgraded = enterpriseTransition(
    'edit',
    record,
    { expectedVersion: 3, assumptions, policyVersions },
    author,
    at,
    id,
    observation,
  );
  assert.equal(upgraded.eventType, 'REOPENED');
  assert.equal(upgraded.record.approval, null);
  assert.equal(upgraded.record.decisionObject.outcome, 'HOLD');
  const e = appendEvent(upgraded.record, upgraded.eventType, author, at, record.headHash);
  assert.ok(verifyHistory({ ...upgraded.record, headHash: e.hash }, [...events, e]));
});

test('corrupted decision evidence cannot be used for review or edit', () => {
  const { record } = enterpriseTransition('create', null, input, author, at, id, observation);
  const corrupted = structuredClone(record);
  corrupted.decisionObject.evidence[0].value = 'different';
  assert.throws(
    () =>
      enterpriseTransition(
        'submit',
        corrupted,
        { expectedVersion: 1 },
        author,
        at,
        id,
        observation,
      ),
    { code: 'INTEGRITY_ERROR' },
  );
  assert.throws(
    () =>
      enterpriseTransition(
        'edit',
        corrupted,
        { expectedVersion: 1, assumptions, policyVersions },
        author,
        at,
        id,
        observation,
      ),
    { code: 'INTEGRITY_ERROR' },
  );
});

test('public proposal score remains HOLD even with complete spans, and stale source is explicit', async () => {
  const file = new URL(
    '../studies/decision-register-v3/evidence/fixtures.json',
    import.meta.url,
  );
  const bundle = JSON.parse(readFileSync(file)).find(
    (x) => x.id === 'company-only' && x.version === 1,
  );
  const current = await buildPublicScopeEnvelope(bundle, bundle.manifestSha256);
  assert.equal(current.decisionObject.status, 'HOLD');
  assert.equal(current.decisionObject.reviewerCapacity.status, 'UNAVAILABLE_PUBLIC_READ_ONLY');
  assert.equal(current.decisionObject.proposalCompleteness.complete, 6);
  assert.deepEqual(current.decisionObject.missingEvidence, ['independentReview']);
  const { receiptSha256, ...payload } = current.decisionObject;
  assert.equal(await sha(JSON.stringify(payload)), receiptSha256);
  const stale = await buildPublicScopeEnvelope(bundle, '0'.repeat(64));
  assert.equal(stale.decisionObject.status, 'HOLD');
  assert.ok(stale.decisionObject.missingEvidence.includes('currentSourceRevision'));
  assert.notEqual(stale.decisionObject.receiptSha256, receiptSha256);
  await assert.rejects(
    buildPublicScopeEnvelope(
      { ...bundle, manifestText: bundle.manifestText + ' ' },
      bundle.manifestSha256,
    ),
    /digest mismatch/,
  );
});
