// Deliberately isolated subprocess used to crash an actual receipt issuer after
// its durable claim commits. Never accepts a remote database endpoint.
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  createOutcomeSigner,
  createReceiptOutboxWorker,
} from '../gateway-outbox-postgres.mjs';
const url = process.env.GATEWAY_OUTBOX_TEST_ISSUER_URL,
  parsed = new URL(url);
assert.equal(parsed.hostname, '127.0.0.1');
assert.equal(parsed.pathname, '/gateway_outbox_test');
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const signer = createOutcomeSigner(Buffer.concat(chunks));
const issuer = new pg.Client({ connectionString: url });
await issuer.connect();
const worker = createReceiptOutboxWorker(issuer, {
  signer,
  workerId: 'crashed_signer',
  leaseSeconds: 1,
});
const claim = await worker.claim();
assert.ok(claim);
console.log(JSON.stringify(claim));
// No provider or action transport is loaded. Parent kills our own test process
// to prove claim persistence/recovery. Guard timeout prevents an orphan.
setTimeout(async () => {
  await issuer.end();
  process.exitCode = 1;
}, 8000);
