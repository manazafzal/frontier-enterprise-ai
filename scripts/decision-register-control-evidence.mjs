// Deterministic named operational cases; synthetic aliases and no external action.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { enterpriseTransition } from '../register-server/control.mjs';
import { appendEvent, verifyHistory } from '../register-server/policy.mjs';
import { CASES } from '../web/decision-register/register.mjs';
const fixturePath = new URL(
  '../fixtures/decision-register-control-cases.json',
  import.meta.url,
);
const outputPath = new URL(
  '../evidence/decision-register-control/named-cases.json',
  import.meta.url,
);
const input = readFileSync(fixturePath);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const authors = {
  author: { id: 'author', roles: ['author'], workspace: 'fictional-replay' },
  reviewer: { id: 'reviewer', roles: ['reviewer'], workspace: 'fictional-replay' },
};
const versions = { vendor: 'vendor-v1', data: 'data-v1', rules: 'rules-v1' };
const results = JSON.parse(input).map((example, i) => {
  const assumptions = {
    ...CASES.find((c) => c.id === example.caseId).assumptions,
    ...example.overrides,
  };
  const id = '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0');
  const events = [];
  const trace = [];
  let record = null;
  for (const [j, step] of example.steps.entries()) {
    const actor = step.action === 'review' ? authors.reviewer : authors.author;
    const body =
      step.action === 'create'
        ? { caseId: example.caseId, assumptions, policyVersions: versions }
        : step.action === 'review'
          ? { expectedVersion: record.version, decision: 'APPROVE' }
          : step.action === 'edit'
            ? {
                expectedVersion: record.version,
                assumptions,
                policyVersions: { ...versions, vendor: step.vendor },
              }
            : { expectedVersion: record.version };
    const at = '2026-12-30T00:00:0' + j + '.000Z';
    const observation = { used: step.used, reviewerIds: step.reviewers };
    const old = record;
    const { record: next, eventType } = enterpriseTransition(
      step.action,
      old,
      body,
      actor,
      at,
      id,
      observation,
    );
    const event = appendEvent(next, eventType, actor, at, old?.headHash ?? null);
    events.push(event);
    record = { ...next, headHash: event.hash };
    assert.equal(record.state, step.state, example.id);
    const decision = record.decisionObject;
    assert.equal(decision.outcome, step.outcome, example.id);
    assert.deepEqual(decision.missingEvidence, step.missing, example.id);
    assert.equal(decision.completeness.complete, step.count, example.id);
    assert.equal(decision.completeness.required, 9, example.id);
    if (step.capacity)
      assert.equal(decision.reviewerCapacity.status, step.capacity, example.id);
    if (step.event) assert.equal(eventType, step.event, example.id);
    if (step.digestChanges) {
      assert.notEqual(decision.evidenceDigest, old.decisionObject.evidenceDigest);
      assert.equal(record.approval, null);
    }
    assert.ok(verifyHistory(record, events), example.id);
    trace.push({
      action: step.action,
      input: { body, observation },
      result: decision.outcome,
      state: record.state,
      reason:
        record.holdReason ??
        (decision.outcome === 'HOLD'
          ? 'Independent review/policy required.'
          : decision.outcome),
      missingEvidence: decision.missingEvidence,
      completeness: decision.completeness,
      receipt: {
        kind: 'SHA256_CHAIN_UNKEYED',
        sequence: event.sequence,
        previousHash: event.previousHash,
        hash: event.hash,
        actor: event.actorId,
        eventType,
        evidenceDigest: decision.evidenceDigest,
        approval: record.approval,
      },
    });
  }
  return {
    id: example.id,
    name: example.name,
    why: example.why,
    residualRisk: example.residualRisk,
    trace,
    chainVerified: verifyHistory(record, events),
    finalHeadHash: record.headHash,
  };
});
const content =
  JSON.stringify(
    {
      scope:
        'Deterministic synthetic local policy replay; no real human reviewers or production decisions.',
      fixture_sha256: sha(input),
      cases: results.length,
      results,
    },
    null,
    2,
  ) + '\n';
if (process.argv[2] === '--write') writeFileSync(outputPath, content);
else if (process.argv[2] === '--verify')
  assert.equal(readFileSync(outputPath, 'utf8'), content);
else throw Error('Choose --write or --verify');
console.log(
  'Named cases:',
  results.length,
  'input sha256:',
  sha(input),
  'result sha256:',
  sha(content),
);
