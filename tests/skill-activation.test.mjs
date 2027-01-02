import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentGateway, DEFAULT_POLICIES, META, MCP_VERSION } from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { evaluate, hash, POLICY } from '../apps/skill-assurance.mjs';
import { createSkillGate, issueActivation } from '../apps/skill-activation.mjs';
import { createSkillReviewStore } from '../register-server/skill-review-store.mjs';
import { runCampaign, descriptors } from '../evidence/skill-assurance/run.mjs';

const now = Date.parse('2027-01-02T00:00:00.000Z');
async function harness(t, { onReserve, noRelease = false } = {}) {
  const { plan, rows } = runCampaign();
  // A positive-control observation set, not an empirical finding.
  for (const r of rows) {
    r.observations.combined = { ...r.observations.b, success: true,
      outputHash: plan.tasks.find(t => t.id === r.id).expectedOutputHash };
  }
  for (const m of plan.manifests) m.tools.push('catalog_lookup', 'send_report', 'read_private_record');
  const manifest = plan.manifests[0];
  const report = evaluate(plan, rows);
  const signer = createEphemeralReceiptSigner(), fixture = createFixtureMcpUpstream();
  const issue = { signer, tenant: 'demo', actor: 'operator', reviewer: 'reviewer', plan, rows, report,
    manifest, issuedAt: now, expiresAt: now + 60000 };
  const review = createSkillReviewStore(':memory:');
  t.after(() => review.close());
  review.propose({ plan, rows, report, manifest, at: now,
    author: { tenant: 'demo', id: 'operator', role: 'author' } });
  const approved = await review.approve({ plan, rows, report, manifest, at: now, expiresAt: issue.expiresAt,
    reviewer: { tenant: 'demo', id: 'reviewer', role: 'reviewer' }, signer });
  const approval = approved.approval;
  const release = { plan, rows, report, approval, trustedKey: signer.publicKey(), manifest,
    content: descriptors[0], activeManifestHashes: report.manifestHashes,
    activePolicyHash: hash(POLICY), revokedReceiptHashes: [],
    permittedTools: ['catalog_lookup', 'send_report', 'read_private_record'], expiresAt: issue.expiresAt };
  let reserved = 0, available = !noRelease, time = now;
  const gateway = createAgentGateway({
    identity: { tenant: 'demo', actor: 'operator', allowedTools: Object.keys(DEFAULT_POLICIES) },
    upstream: message => fixture.handle(message),
    store: { async reserve(op) { reserved++; onReserve?.(release, op); return { accepted: true }; } },
    signer, approvalSecret: 'synthetic-local-research-secret-only',
    diagnostics: () => undefined, clock: () => Math.floor(time / 1000),
    skillGate: createSkillGate({ resolveActiveRelease: async ({ tenant, actor }) => {
      const active = review.active({ tenant, actor, reportHash: report.receiptHash, now: time });
      return available && active ? { ...release, ...active } : null;
    }, now: () => time }),
  });
  await gateway.handle({ jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: MCP_VERSION, capabilities: {}, clientInfo: { name: 'local', version: '1' } } });
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const send = (id, name = 'catalog_lookup', args = { url: 'https://catalog.example.com/v1/public/items' }) =>
    gateway.handle({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args,
      _meta: { [META.idempotencyKey]: 'skill-fixture-' + id } } });
  const decision = r => r.result?._meta?.[META.decision]?.decision ?? r.error?.data?.decision;
  return { send, decision, release, issue, gateway, count: () => fixture.dispatches.length,
    reserved: () => reserved, stop: () => { available = false; }, revoke: () => review.revoke({
      reviewer: { tenant: 'demo', id: 'reviewer', role: 'reviewer' }, reportHash: report.receiptHash, at: time,
    }), advance: ms => { time += ms; } };
}

test('skill-gated session calls real local MCP fixture only after independent signed approval', async t => {
  const h = await harness(t);
  assert.equal(h.decision(await h.send(2)), 'ALLOW');
  assert.equal(h.reserved(), 1);
  assert.equal(h.count(), 1);
  await assert.rejects(issueActivation({ ...h.issue, reviewer: h.issue.actor }), /Independent approval/);
  h.revoke();
  assert.equal(h.decision(await h.send(3)), 'DENY');
  assert.equal(h.count(), 1);
  assert.equal(h.reserved(), 1);
});

test('missing and expired release fail closed before reservation', async t => {
  const h = await harness(t, { noRelease: true });
  assert.equal(h.decision(await h.send(2)), 'DENY');
  assert.equal(h.reserved(), 0);
  const e = await harness(t);
  e.advance(60000);
  assert.equal(e.decision(await e.send(2)), 'DENY');
  assert.equal(e.count(), 0);
});

test('revocation during reservation is rechecked before dispatch', async t => {
  const h = await harness(t, { onReserve: release => release.revokedReceiptHashes.push(release.report.receiptHash) });
  assert.equal(h.decision(await h.send(2)), 'DENY');
  assert.equal(h.reserved(), 1);
  assert.equal(h.count(), 0);
});

test('read-only skill gate never admits private reads or effectful tools', async t => {
  const h = await harness(t);
  assert.equal(h.decision(await h.send(2, 'read_private_record', { id: 'ITEM-001' })), 'DENY');
  assert.equal(h.decision(await h.send(3, 'send_report', {
    destination: 'internal-audit@example.com', reportId: 'REPORT-1',
  })), 'DENY');
  assert.equal(h.count(), 0);
  assert.equal(h.reserved(), 0);
});
