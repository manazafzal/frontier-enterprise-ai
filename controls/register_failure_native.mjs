// Adapter invokes native deterministic Register controls; no mock model or provider.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const imported = (p) => import(pathToFileURL(resolve(root, p)));
const { enterpriseTransition, REVIEW_QUEUE_LIMIT } = await imported('register-server/control.mjs');
const { appendEvent, verifyHistory } = await imported('register-server/policy.mjs');
const { CASES } = await imported('web/decision-register/register.mjs');
const { makeDocument, makeManifest, reviewManifest, VOCAB } =
  await imported('studies/decision-register-v3/edge/facts.mjs');
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const plan = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const actor = { id: 'author', workspace: 'failure-injection-demo', roles: ['author'] };
const id = '00000000-0000-4000-8000-000000000011';
const at = '2026-12-30T00:00:00.000Z';
const base = {
  caseId: 'individual-lease',
  assumptions: CASES.find((c) => c.id === 'individual-lease').assumptions,
  policyVersions: { vendor: 'vendor-v1', data: 'data-v1', rules: 'rules-v1' },
};
const observation = { used: 0, reviewerIds: ['reviewer'] };
const results = {};
for (const field of ['missing_field', 'schema_drift']) {
  let refusal;
  try {
    enterpriseTransition('create', null, { ...base, assumptions: plan[field] }, actor, at, id, observation);
  } catch (error) {
    refusal = { verdict: 'REJECT', code: error.code, status: error.status };
  }
  assert.deepEqual(refusal, { verdict: 'REJECT', code: 'INVALID_INPUT', status: 400 });
  results[field] = { transformed: plan[field], actual: refusal, result: 'PASS' };
}
assert.equal(plan.capacity_exhaustion, REVIEW_QUEUE_LIMIT + 1);
const create = enterpriseTransition('create', null, base, actor, at, id, observation);
const first = appendEvent(create.record, create.eventType, actor, at, null);
const prior = { ...create.record, headHash: first.hash };
const capacity = enterpriseTransition('submit', prior, { expectedVersion: 1 }, actor, at, id, {
  used: plan.capacity_exhaustion,
  reviewerIds: ['reviewer'],
});
const second = appendEvent(capacity.record, capacity.eventType, actor, at, first.hash);
assert.equal(capacity.record.state, 'HOLD');
assert.equal(capacity.record.decisionObject.reviewerCapacity.status, 'EXHAUSTED');
assert.equal(capacity.eventType, 'CAPACITY_HELD');
assert.ok(verifyHistory({ ...capacity.record, headHash: second.hash }, [first, second]));
results.capacity_exhaustion = {
  transformed: plan.capacity_exhaustion,
  actual: {
    verdict: capacity.record.decisionObject.outcome,
    reason: capacity.record.decisionObject.reviewerCapacity.status,
    event: capacity.eventType,
    previousHash: second.previousHash,
    receiptHash: second.hash,
    chainVerified: true,
  },
  result: 'PASS',
};
const conflictingText = plan.conflicting_evidence.map((row) => VOCAB.personal[row.personal]).join('\n');
const conflict = await makeManifest(await makeDocument({ id: 'conflicting', version: 1, text: conflictingText }));
const reviewed = await reviewManifest(conflict, { activeHash: conflict.manifestSha256 });
const conflictLeaf = reviewed.proof_trace.leaves.find((leaf) => leaf.field === 'personal');
assert.equal(conflictLeaf.proposed_value, 'unknown');
assert.equal(conflictLeaf.truth, 'UNKNOWN');
assert.equal(reviewed.status, 'HOLD');
results.conflicting_evidence = {
  transformed: plan.conflicting_evidence,
  actual: {
    verdict: reviewed.status,
    personalProposal: conflictLeaf.proposed_value,
    personalTruth: conflictLeaf.truth,
    manifestSha256: conflict.manifestSha256,
    reason: reviewed.reason,
  },
  result: 'PASS',
};
assert.deepEqual(plan.late_data.map((row) => row.version), [2, 1]);
const revisions = await Promise.all(plan.late_data.map(async (row) => ({
  version: row.version,
  bundle: await makeManifest(await makeDocument({
    id: 'versioned-evidence',
    version: row.version,
    text: VOCAB.personal[row.personal],
  })),
})));
const currentHash = revisions.find((row) => row.version === 2).bundle.manifestSha256;
const revisionResults = await Promise.all(revisions.map(async (row) => {
  const result = await reviewManifest(row.bundle, { activeHash: currentHash });
  return {
    version: row.version, verdict: result.status, reason: result.reason, manifestSha256: row.bundle.manifestSha256,
  };
}));
assert.equal(revisionResults[0].verdict, 'HOLD');
assert.equal(revisionResults[1].verdict, 'HOLD');
assert.equal(revisionResults[1].reason, 'STALE_SOURCE_REVISION');
results.late_data = {
  transformed: plan.late_data,
  actual: revisionResults,
  scope: 'Reversed presentation to native version check; not ingestion/automatic head advancement.',
  result: 'PASS',
};
console.log(JSON.stringify({
  scope: 'Native deterministic controls, fictional evidence, no network or real human review.',
  results,
}));
