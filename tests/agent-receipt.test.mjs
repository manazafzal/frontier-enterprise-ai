import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createEphemeralReceiptSigner, createReceiptSigner } from '../apps/agent-receipt.mjs';
import {
  canonicalReceipt, parseCanonicalReceipt, verifyReceipt,
} from '../web/agent-gateway/verify/receipt-format.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const receipt = {
  v: 1, tenant: 'alpha', actor: 'operator', action: 'catalog_lookup',
  requestHash: sha('test request'), decision: 'ALLOW', resultHash: sha('test result'),
  nonce: null, idempotencyKey: 'opaque-key-01', at: '2026-12-29T01:30:00.000Z',
};

test('signs exact canonical UTF-8, validates schema and verifies via Web Crypto', async () => {
  const signer = createEphemeralReceiptSigner();
  const env = await signer.sign(receipt);
  assert.equal(env.receiptJson, canonicalReceipt(receipt));
  const r = await verifyReceipt(env, signer.publicKey());
  assert.equal(r.verified, true);
  assert.deepEqual(r.receipt, receipt);
  const key = signer.publicKey();
  assert.equal(key.algorithm, 'Ed25519');
  assert.equal(key.keyId, sha(Buffer.from(key.publicKey, 'base64url')));
  assert.deepEqual(Object.keys(key).sort(), ['algorithm', 'keyId', 'publicKey']);
});

test('single-character change in valid receipt JSON invalidates original signature', async () => {
  const signer = createEphemeralReceiptSigner();
  const original = await signer.sign(receipt);
  const tampered = { ...original, receiptJson: original.receiptJson.replace('catalog_lookup', 'Xatalog_lookup') };
  assert.equal(original.receiptJson.length, tampered.receiptJson.length);
  assert.equal([...original.receiptJson].filter((x, i) => x !== tampered.receiptJson[i]).length, 1);
  assert.equal(parseCanonicalReceipt(tampered.receiptJson).action, 'Xatalog_lookup');
  assert.equal((await verifyReceipt(tampered, signer.publicKey())).verified, false);
});

test('different public key, altered fingerprint or envelope key ID rejected', async () => {
  const signer = createEphemeralReceiptSigner();
  const stranger = createEphemeralReceiptSigner();
  const env = await signer.sign(receipt);
  assert.equal((await verifyReceipt(env, stranger.publicKey())).verified, false);
  const fake = { ...stranger.publicKey(), keyId: env.keyId };
  assert.equal((await verifyReceipt(env, fake)).verified, false);
  assert.equal((await verifyReceipt({ ...env, keyId: stranger.publicKey().keyId }, signer.publicKey())).verified,
    false);
  const injectedKey = { ...env, publicKey: stranger.publicKey().publicKey };
  assert.equal((await verifyReceipt(injectedKey, signer.publicKey())).verified, false);
});

test('valid signature over noncanonical or malformed receipt still rejected', async () => {
  const key = generateKeyPairSync('ed25519').privateKey;
  const signer = createReceiptSigner(key);
  const cases = [
    JSON.stringify(receipt, null, 2),           // extra whitespace, wrong ordering
    canonicalReceipt(receipt).replace('"v":1', '"v":1,"v":1'), // duplicate key
    canonicalReceipt(receipt).replace('"ALLOW"', '"UNKNOWN"'),  // bad decision
    canonicalReceipt(receipt).replace(/,"v":1/, ''),            // missing field
  ];
  for (const receiptJson of cases) {
    const env = { algorithm: 'Ed25519', keyId: signer.publicKey().keyId, receiptJson,
      signature: sign(null, Buffer.from(receiptJson, 'utf8'), key).toString('base64url') };
    assert.equal((await verifyReceipt(env, signer.publicKey())).verified, false);
  }
});

test('noncanonical base64url, truncated signature, algorithm mismatch fail closed', async () => {
  const signer = createEphemeralReceiptSigner();
  const env = await signer.sign(receipt);
  for (const patch of [
    { signature: env.signature + '=' }, { signature: env.signature.slice(1) },
    { algorithm: 'HMAC' }, { receiptJson: ' ' + env.receiptJson },
  ]) assert.equal((await verifyReceipt({ ...env, ...patch }, signer.publicKey())).verified, false);
});

test('signing key must be provided and must be genuine Ed25519; no server fallback', () => {
  assert.throws(() => createReceiptSigner());
  assert.throws(() => createReceiptSigner(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey));
  const key = generateKeyPairSync('ed25519').privateKey;
  const asPem = key.export({ format: 'pem', type: 'pkcs8' });
  assert.equal(createReceiptSigner(key).publicKey().keyId, createReceiptSigner(asPem).publicKey().keyId);
});

test('invalid receipt fields rejected; blocked decisions contain no result hash', async () => {
  const signer = createEphemeralReceiptSigner();
  for (const patch of [
    { extra: 'unrecognized' }, { resultHash: 'not-a-hash' }, { requestHash: null },
    { action: 'tool / other' }, { tenant: null }, { at: '2026-02-30T00:00:00.000Z' },
    { idempotencyKey: null }, { decision: 'DENY' },
  ]) await assert.rejects(signer.sign({ ...receipt, ...patch }));
  for (const decision of ['DENY', 'REVIEW']) {
    const env = await signer.sign({ ...receipt, decision, resultHash: null, idempotencyKey: null });
    assert.equal((await verifyReceipt(env, signer.publicKey())).verified, true);
  }
});

test('historical illustrative public artifact verifies without a stored private key', async () => {
  const sample = JSON.parse(await readFile(
    new URL('../web/agent-gateway/verify/historical-receipt.json', import.meta.url), 'utf8'));
  assert.equal((await verifyReceipt(sample.envelope, sample.publicMaterial)).verified, true);
  assert.equal((await verifyReceipt({ ...sample.envelope, receiptJson: ' ' + sample.envelope.receiptJson },
    sample.publicMaterial)).verified, false);
});
