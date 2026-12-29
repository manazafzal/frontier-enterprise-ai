import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';

const sample = {
  tenant: 'tenant-one',
  actor: 'actor-one',
  idempotencyKey: 'request-123',
  requestHash: 'a'.repeat(64),
  nonce: 'approval-123',
  expiresAt: 1800000000,
};
test('PostgreSQL adapter parameterizes all values and has no memory fallback', async () => {
  let count = 0;
  const store = createPostgresGatewayStore({
    async query(sql, params) {
      count++;
      assert.match(sql, /agent_gateway_private\.reserve_action/);
      assert.match(sql, /\$6::bigint/);
      assert.deepEqual(params, [
        sample.tenant,
        sample.actor,
        sample.idempotencyKey,
        sample.requestHash,
        sample.nonce,
        sample.expiresAt,
      ]);
      return { rows: [{ reason: 'RESERVED' }] };
    },
  });
  assert.equal(store.kind, 'POSTGRESQL_DURABLE');
  assert.deepEqual(await store.reserve(sample), { accepted: true, reason: 'RESERVED' });
  assert.deepEqual(await store.reserve({ ...sample, actor: "x'; SELECT 1; --" }), {
    accepted: false,
    reason: 'INVALID_RESERVATION',
  });
  assert.equal(count, 1);
});

test('reservation store rejects absent database, protocol ambiguity and query failure', async () => {
  assert.throws(() => createPostgresGatewayStore(null), /PostgreSQL/);
  for (const query of [
    async () => { throw new Error('database unreachable'); },
    async () => ({ rows: [] }),
    async () => ({ rows: [{ reason: 'MAYBE' }] }),
    async () => ({ rows: [{ reason: 'RESERVED' }, { reason: 'RESERVED' }] }),
  ]) {
    const store = createPostgresGatewayStore({ query });
    assert.deepEqual(await store.reserve(sample), {
      accepted: false, reason: 'STORE_UNAVAILABLE',
    });
  }
});

test('all explicit database rejection codes remain rejection, no result reuse', async () => {
  for (const reason of [
    'REPLAY', 'IDEMPOTENCY_REPLAY', 'IDEMPOTENCY_CONFLICT', 'EXPIRED',
    'INVALID_RESERVATION', 'STORE_UNAVAILABLE',
  ]) {
    const store = createPostgresGatewayStore({ query: async () => ({ rows: [{ reason }] }) });
    assert.deepEqual(await store.reserve(sample), { accepted: false, reason });
  }
});

test('nonce and expiry must be valid together; nullable pair is parameterized', async () => {
  const store = createPostgresGatewayStore({
    async query(_sql, params) {
      assert.deepEqual(params.slice(-2), [null, null]);
      return { rows: [{ reason: 'RESERVED' }] };
    },
  });
  for (const changes of [
    { nonce: null }, { expiresAt: null }, { requestHash: 'wrong' }, { idempotencyKey: 'short' },
    { expiresAt: NaN }, { expiresAt: 4102444801 }, { nonce: 'abc' },
  ]) {
    assert.equal((await store.reserve({ ...sample, ...changes })).reason, 'INVALID_RESERVATION');
  }
  assert.equal((await store.reserve({ ...sample, nonce: null, expiresAt: null })).accepted, true);
});
