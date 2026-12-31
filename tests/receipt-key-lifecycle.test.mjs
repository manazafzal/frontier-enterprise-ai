import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { createReceiptSigner } from '../apps/agent-receipt.mjs';
import { createAgentGateway, META, MCP_VERSION } from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
import {
  createLifecycleReceiptSigner, loadReceiptKeyRegistry, verifyLifecycleReceipt,
} from '../apps/receipt-key-lifecycle.mjs';
const hash = (s) => createHash('sha256').update(s).digest('hex');
const start = '2026-01-01T00:00:00.000Z';
const switchAt = '2026-01-02T00:00:00.000Z';
const before = '2026-01-01T23:59:00.000Z';
const after = '2026-01-02T00:01:00.000Z';
const end = '2026-01-03T00:00:00.000Z';
const key = () => generateKeyPairSync('ed25519').privateKey;
const one = key();
const two = key();
const entry = (privateKey, state, notBefore, notAfter, retiredAt = null) => ({
  ...createReceiptSigner(privateKey).publicKey(), state, notBefore, notAfter, retiredAt,
});
const activeOne = entry(one, 'ACTIVE', start, end);
const pendingTwo = entry(two, 'PENDING', switchAt, end);
const first = { v: 1, keys: [activeOne, pendingTwo] };
const retiredOne = entry(one, 'VERIFY_ONLY', start, end, switchAt);
const activeTwo = entry(two, 'ACTIVE', switchAt, end);
const rotated = { v: 1, keys: [retiredOne, activeTwo] };
const receipt = (at) => ({
  v: 1, tenant: 'demo', actor: 'operator', action: 'read_report',
  requestHash: hash('fixture'), decision: 'ALLOW', resultHash: hash('result'),
  nonce: null, idempotencyKey: 'test-fixture', at,
});

test('overlapping public-key publication, first issuance and historic verification after rotation', async () => {
  const issuer = createLifecycleReceiptSigner(one, first, () => Date.parse(before));
  const signed = await issuer.sign(receipt(before));
  const result = await verifyLifecycleReceipt(signed, rotated);
  assert.equal(result.verified, true);
  assert.equal(result.keyState, 'VERIFY_ONLY');
  assert.equal(result.trustedTimestamp, false);
});
test('new active key issues and verifies without invalidating old canonical receipt format', async () => {
  const signed = await createLifecycleReceiptSigner(two, rotated, () => Date.parse(after)).sign(receipt(after));
  assert.equal((await verifyLifecycleReceipt(signed, rotated)).verified, true);
  assert.equal(signed.keyId, activeTwo.keyId);
});
test('pending and verify-only keys never issue', () => {
  assert.throws(() => createLifecycleReceiptSigner(two, first, () => Date.parse(before)));
  assert.throws(() => createLifecycleReceiptSigner(one, rotated, () => Date.parse(after)));
});
test('retired material is accepted only for receipts in the old validity interval', async () => {
  const signed = await createReceiptSigner(one).sign(receipt(after));
  assert.equal((await verifyLifecycleReceipt(signed, rotated)).verified, false);
});
test('revoked material never verifies, even for a historically valid receipt', async () => {
  const signed = await createReceiptSigner(one).sign(receipt(before));
  assert.equal((await verifyLifecycleReceipt(signed, {
    v: 1, keys: [{ ...retiredOne, state: 'REVOKED' }, activeTwo],
  })).verified, false);
});
test('expiry checked when signer starts and again for each issuance', async () => {
  assert.throws(() => createLifecycleReceiptSigner(two, rotated, () => Date.parse(end)));
  let now = Date.parse(after);
  const signer = createLifecycleReceiptSigner(two, rotated, () => now);
  now = Date.parse(end);
  await assert.rejects(signer.sign(receipt(end)));
});
test('receipt timestamp must be in the bounded signing interval', async () => {
  const signer = createLifecycleReceiptSigner(two, rotated, () => Date.parse(after));
  await assert.rejects(signer.sign(receipt(before)));
  await assert.rejects(signer.sign(receipt('2026-01-02T00:05:00.000Z')));
});
test('invalid operator snapshots, duplicate keys and fingerprint mismatches fail closed', () => {
  for (const invalid of [
    { v: 1, keys: [pendingTwo] },
    { v: 1, keys: [activeOne, activeTwo] },
    { v: 1, keys: [activeOne, activeOne] },
    { v: 1, keys: [{ ...activeOne, keyId: '0'.repeat(64) }] },
    { v: 1, keys: [{ ...activeOne, notAfter: start }] },
    { v: 1, keys: [{ ...retiredOne, retiredAt: null }, activeTwo] },
  ]) assert.throws(() => loadReceiptKeyRegistry(invalid));
});

test('actual local Gateway normal fixture action ceases when lifecycle key expires', async () => {
  let now = Date.parse(after);
  let reservations = 0;
  const upstream = createFixtureMcpUpstream();
  const gateway = createAgentGateway({
    identity: { tenant: 'demo', actor: 'operator', allowedTools: ['catalog_lookup'], taints: [] },
    upstream: upstream.handle,
    store: { async reserve() { reservations++; return { accepted: true }; } },
    signer: createLifecycleReceiptSigner(two, rotated, () => now),
    approvalSecret: 'isolated-local-fixture-only-approval-secret',
    clock: () => Math.floor(now / 1000),
  });
  await gateway.handle({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: MCP_VERSION, capabilities: {}, clientInfo: { name: 'fixture', version: '1.0' } },
  });
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const call = (id) => gateway.handle({
    jsonrpc: '2.0', id, method: 'tools/call',
    params: { name: 'catalog_lookup', arguments: { url: 'https://catalog.example.com/v1/public/items' } },
  });
  const result = await call(2);
  assert.equal(result.result._meta[META.decision].decision, 'ALLOW');
  assert.equal((await verifyLifecycleReceipt(result.result._meta[META.receipt], rotated)).verified, true);
  assert.equal(reservations, 1);
  assert.equal(upstream.dispatches.length, 1);
  now = Date.parse(end);
  const unavailable = await call(3);
  assert.equal(unavailable.error.data.decision, 'DENY');
  assert.equal(reservations, 1);
  assert.equal(upstream.dispatches.length, 1);
});
