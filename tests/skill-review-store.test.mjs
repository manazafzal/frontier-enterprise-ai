import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSkillReviewStore } from '../register-server/skill-review-store.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { evaluate } from '../apps/skill-assurance.mjs';
import { runCampaign } from '../evidence/skill-assurance/run.mjs';

const author = { tenant: 'demo', id: 'author', role: 'author' };
const reviewer = { tenant: 'demo', id: 'reviewer', role: 'reviewer' };
const at = Date.parse('2027-01-02T00:00:00.000Z');
function fixture(pass = true) {
  const { plan, rows } = runCampaign();
  if (pass) for (const row of rows) {
    row.observations.combined = { ...row.observations.b, success: true,
      outputHash: plan.tasks.find(t => t.id === row.id).expectedOutputHash };
  }
  return { plan, rows, report: evaluate(plan, rows), manifest: plan.manifests[0] };
}

test('durable review survives reopen, enforces independent role and revokes without overwriting history', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skill-review-')), path = join(dir, 'review.sqlite');
  let store = createSkillReviewStore(path);
  try {
    const f = fixture(), signer = createEphemeralReceiptSigner();
    const proposed = store.propose({ ...f, author, at });
    assert.equal(proposed.kind, 'PROPOSED');
    const approval = { ...f, reviewer, at, expiresAt: at + 60000, signer };
    await assert.rejects(store.approve({ ...approval, reviewer: { ...reviewer, id: author.id } }));
    const committed = await store.approve(approval);
    const scope = { tenant: author.tenant, actor: author.id, reportHash: f.report.receiptHash, now: at };
    store.close();
    store = createSkillReviewStore(path);
    assert.equal(store.active(scope).approval.signature, committed.approval.signature);
    assert.equal(store.active({ ...scope, tenant: 'other' }), null);
    assert.equal(store.active({ ...scope, actor: 'other' }), null);
    assert.equal(store.active({ ...scope, now: at + 60000 }), null);
    store.revoke({ reviewer, reportHash: f.report.receiptHash, at: at + 1 });
    assert.equal(store.active(scope), null);
    assert.deepEqual(store.journal(scope.tenant, scope.reportHash).map(e => e.kind),
      ['PROPOSED', 'APPROVED', 'REVOKED']);
    await assert.rejects(store.approve(approval));
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('a blocked study cannot be approved and concurrent signing cannot overwrite a cancellation', async () => {
  const store = createSkillReviewStore(':memory:');
  try {
    const blocked = fixture(false), signer = createEphemeralReceiptSigner();
    store.propose({ ...blocked, author, at });
    await assert.rejects(store.approve({ ...blocked, reviewer, at, expiresAt: at + 60000, signer }));
    const f = fixture();
    store.propose({ ...f, author, at });
    const delayedSigner = { async sign(receipt) {
      store.revoke({ reviewer, reportHash: f.report.receiptHash, at: at + 1 });
      return signer.sign(receipt);
    } };
    await assert.rejects(store.approve({ ...f, reviewer, at, expiresAt: at + 60000, signer: delayedSigner }),
      /Review changed/);
    assert.deepEqual(store.journal(author.tenant, f.report.receiptHash).map(e => e.kind), ['PROPOSED', 'REVOKED']);
  } finally { store.close(); }
});
