// Run only against a dedicated disposable PostgreSQL database after the migration.
// See docs/agent-gateway-postgres.md for setup. Uses independent TCP connections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';

const adminUrl = process.env.GATEWAY_TEST_ADMIN_URL;
const runtimeUrl = process.env.GATEWAY_TEST_RUNTIME_URL;
const safeLocal = (value) => {
  const url = new URL(value);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1', 'only explicit localhost allowed');
  assert.equal(url.pathname, '/gateway_replay_test', 'only disposable test DB allowed');
  return value;
};
const make = (url) => new pg.Client({ connectionString: safeLocal(url) });
const clock = async (admin) => {
  const { rows } = await admin.query('SELECT floor(extract(epoch FROM clock_timestamp())) AS epoch');
  return Number(rows[0].epoch);
};
const newId = (prefix) => prefix + '-' + randomUUID();
const record = (now, fields = {}) => ({
  tenant: 'testing-' + randomUUID(),
  actor: 'test-actor',
  idempotencyKey: newId('request'),
  requestHash: 'a'.repeat(64),
  nonce: newId('nonce'),
  expiresAt: now + 90,
  ...fields,
});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const exactlyOne = (results, reason) => {
  assert.equal(results.length, 16);
  assert.equal(results.filter((x) => x.accepted).length, 1);
  assert.equal(results.filter((x) => x.reason === reason).length, 15);
};

test('durable reservation migration against real PostgreSQL with 16 independent connections', async () => {
  const admin = make(adminUrl);
  const clients = Array.from({ length: 16 }, () => make(runtimeUrl));
  await admin.connect();
  try {
    await Promise.all(clients.map((client) => client.connect()));
    const stores = clients.map((client) => createPostgresGatewayStore(client));
    const pids = await Promise.all(clients.map((client) => client.query('SELECT pg_backend_pid() AS pid')));
    assert.equal(new Set(pids.map((r) => r.rows[0].pid)).size, 16);
    const version = (await admin.query('SELECT version()')).rows[0].version;
    console.log('POSTGRESQL_VERSION', version);
    console.log('INDEPENDENT_CONNECTIONS', pids.length);
    const constraints = await admin.query(`
      SELECT conname, pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid = 'agent_gateway_private.reservations'::regclass
    `);
    assert.ok(constraints.rows.some((x) => /UNIQUE \(tenant, nonce\)/.test(x.definition)));
    assert.ok(constraints.rows.some(
      (x) => /PRIMARY KEY \(tenant, actor, idempotency_key\)/.test(x.definition),
    ));
    let now = await clock(admin);
    const oneNonce = record(now);
    const nonceRace = await Promise.all(stores.map((store, i) => store.reserve({
      ...oneNonce, idempotencyKey: 'nonce-race-' + i,
    })));
    exactlyOne(nonceRace, 'REPLAY');
    console.log('NONCE_RACE', JSON.stringify(nonceRace.reduce((m, x) => {
      m[x.reason] = (m[x.reason] || 0) + 1; return m;
    }, {})));

    const oneKey = record(now);
    const keyRace = await Promise.all(stores.map((store, i) => store.reserve({
      ...oneKey, nonce: 'idempotency-race-' + i,
    })));
    exactlyOne(keyRace, 'IDEMPOTENCY_REPLAY');
    console.log('IDEMPOTENCY_RACE', JSON.stringify(keyRace.reduce((m, x) => {
      m[x.reason] = (m[x.reason] || 0) + 1; return m;
    }, {})));

    assert.equal((await stores[0].reserve({
      ...oneKey, nonce: newId('different-nonce'), requestHash: 'b'.repeat(64),
    })).reason, 'IDEMPOTENCY_CONFLICT');
    assert.equal((await stores[1].reserve({
      ...oneNonce, actor: 'second-actor', idempotencyKey: newId('second-actor'),
    })).reason, 'REPLAY');
    assert.equal((await stores[2].reserve({
      ...oneKey, actor: 'second-actor', nonce: newId('new-nonce'),
    })).accepted, true);
    assert.equal((await stores[3].reserve({
      ...oneNonce, tenant: newId('second-tenant'),
    })).accepted, true);

    const another = make(runtimeUrl);
    await another.connect();
    try {
      const fresh = createPostgresGatewayStore(another);
      assert.equal((await fresh.reserve(oneKey)).reason, 'IDEMPOTENCY_REPLAY');
    } finally { await another.end(); }

    now = await clock(admin);
    assert.equal((await stores[0].reserve(record(now, { expiresAt: now }))).reason, 'EXPIRED');
    assert.equal((await stores[0].reserve(record(now, { expiresAt: now + 126 }))).reason, 'INVALID_RESERVATION');

    const rolledBack = record(now);
    await clients[0].query('BEGIN');
    try {
      assert.equal((await stores[0].reserve(rolledBack)).accepted, true);
    } finally { await clients[0].query('ROLLBACK'); }
    assert.equal((await stores[1].reserve(rolledBack)).accepted, true);

    // Pending competing transaction blocks uniqueness check until after expiry.
    // It is rolled back, so only the second candidate would otherwise succeed.
    const expiring = record(await clock(admin), { expiresAt: (await clock(admin)) + 2 });
    await admin.query('BEGIN');
    let pending;
    try {
      await admin.query(`
        INSERT INTO agent_gateway_private.reservations
          (tenant,actor,idempotency_key,request_hash,nonce,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6)
      `, [
        expiring.tenant, expiring.actor, newId('conflicting-key'),
        expiring.requestHash, expiring.nonce, expiring.expiresAt,
      ]);
      pending = stores[0].reserve(expiring);
      await wait(2300);
    } finally { await admin.query('ROLLBACK'); }
    assert.equal((await pending).reason, 'EXPIRED');
    const burned = await admin.query(`
      SELECT count(*)::integer AS count FROM agent_gateway_private.reservations
      WHERE tenant=$1 AND nonce=$2
    `, [expiring.tenant, expiring.nonce]);
    assert.equal(burned.rows[0].count, 1);
    console.log('EXPIRY_DURING_UNIQUE_LOCK', 'EXPIRED; reservation burned');

    // Runtime role has only the capability to call the enum-returning
    // function; cannot directly read or mutate the replay ledger.
    for (const sql of [
      'SELECT * FROM agent_gateway_private.reservations',
      'DELETE FROM agent_gateway_private.reservations',
      "UPDATE agent_gateway_private.reservations SET request_hash='bad'",
      'INSERT INTO agent_gateway_private.reservations DEFAULT VALUES',
    ]) {
      await assert.rejects(clients[0].query(sql), (error) => error.code === '42501');
    }
    const privileges = await admin.query(`
      SELECT has_schema_privilege('gateway_replay_untrusted', 'agent_gateway_private', 'USAGE') AS usage,
        has_function_privilege('gateway_replay_untrusted',
          'agent_gateway_private.reserve_action(text,text,text,text,text,bigint)', 'EXECUTE') AS execute
    `);
    assert.deepEqual(privileges.rows[0], { usage: false, execute: false });
    await admin.query('SET ROLE gateway_replay_untrusted');
    try {
      await assert.rejects(
        admin.query('SELECT agent_gateway_private.reserve_action(NULL,NULL,NULL,NULL,NULL,NULL)'),
        (error) => error.code === '42501',
      );
    } finally { await admin.query('RESET ROLE'); }
    console.log('REPLAY_RECONNECT_BINDING_ROLLBACK_EXPIRY_PRIVILEGES', 'PASS');
  } finally {
    await Promise.allSettled(clients.map((client) => client.end()));
    await admin.end();
  }
});
