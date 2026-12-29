import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import {
  createPgEmbeddingStore,
  createPgEmbeddingCache,
  createBgeM3Embedder,
  BGE_M3,
} from '../bge-m3.mjs';

const { Pool } = pg;

test('real PostgreSQL global UTC budget, concurrent cap, private role/cache permissions', async () => {
  const admin = new Pool({ connectionString: process.env.BGE_TEST_ADMIN_URL, max: 1 });
  const runtime = new Pool({ connectionString: process.env.BGE_TEST_RUNTIME_URL, max: 40 });
  const store = createPgEmbeddingStore(runtime);
  const cache = createPgEmbeddingCache(runtime);
  try {
    const { rows } = await admin.query(
      "select (clock_timestamp() at time zone 'UTC')::date::text as day",
    );
    const day = rows[0].day;
    const prev = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
    const next = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
    assert.equal((await store.reserve({ day: prev, neurons: 10 })).accepted, false);
    assert.equal((await store.reserve({ day: next, neurons: 10 })).accepted, false);
    for (const x of [0, -1, 10001])
      assert.equal((await store.reserve({ day, neurons: x })).accepted, false);
    assert.equal(
      (await admin.query('select count(*) from chronicle_budget_private.daily_usage')).rows[0]
        .count,
      '0',
    );
    const clients = await Promise.all(Array.from({ length: 40 }, () => runtime.connect()));
    let pids, concurrency;
    try {
      pids = await Promise.all(
        clients.map(
          async (c) => (await c.query('select pg_backend_pid() as pid')).rows[0].pid,
        ),
      );
      assert.equal(new Set(pids).size, 40);
      concurrency = await Promise.all(
        clients.map((c) => createPgEmbeddingStore(c).reserve({ day, neurons: 300 })),
      );
    } finally {
      clients.forEach((c) => c.release());
    }
    assert.equal(concurrency.filter((x) => x.accepted).length, 33);
    assert.equal(concurrency.filter((x) => !x.accepted).length, 7);
    const result = await admin.query('select used from chronicle_budget_private.daily_usage');
    assert.equal(result.rows[0].used, 9900);
    assert.equal((await store.reserve({ day, neurons: 100 })).accepted, true);
    assert.equal((await store.reserve({ day, neurons: 1 })).accepted, false);
    assert.equal(
      (await admin.query('select used from chronicle_budget_private.daily_usage')).rows[0]
        .used,
      10000,
    );
    // Role cannot forge/decrement by directly updating the ledger, and anonymous
    // role cannot reach the internal functions at all.
    await assert.rejects(
      runtime.query('update chronicle_budget_private.daily_usage set used=0'),
      /permission denied/,
    );
    await assert.rejects(
      runtime.query('select * from chronicle_budget_private.daily_usage'),
      /permission denied/,
    );
    await assert.rejects(
      runtime.query('select * from chronicle_budget_private.embedding_cache'),
      /permission denied/,
    );
    await assert.rejects(
      admin.query(
        'set role chronicle_untrusted; select chronicle_budget_private.reserve_neurons(current_date,1)',
      ),
      /permission denied/,
    );
    await admin.query('reset role');

    // Reset only by the disposable cluster admin to isolate the cache test.
    await admin.query('truncate chronicle_budget_private.daily_usage');
    const calls = [];
    const ai = {
      async run(model, payload) {
        calls.push({ model, payload });
        return {
          shape: [payload.text.length, 1024],
          data: payload.text.map(() => [1, ...Array(1023).fill(0)]),
        };
      },
    };
    const adapter = createBgeM3Embedder({ ai, store, cache, enabled: true });
    const first = await adapter.embed(['fictional clause'], {
      tenant: 'demo',
      role: 'leasing',
    });
    assert.equal(first.mode, 'BGE-M3');
    assert.equal(first.reservedNeurons, 70);
    const second = await adapter.embed(['fictional clause'], {
      tenant: 'demo',
      role: 'leasing',
    });
    assert.equal(second.cacheHits, 1);
    assert.equal(second.reservedNeurons, 0);
    const other = await adapter.embed(['fictional clause'], {
      tenant: 'demo',
      role: 'public',
    });
    assert.equal(other.cacheHits, 0);
    assert.equal(other.reservedNeurons, 70);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].model, BGE_M3);
    const usage = await admin.query('select used from chronicle_budget_private.daily_usage');
    assert.equal(usage.rows[0].used, 140);
    const entries = await admin.query(
      'select entry from chronicle_budget_private.embedding_cache',
    );
    assert.equal(entries.rows.length, 2);
    assert.ok(entries.rows.every((x) => !Object.hasOwn(x.entry, 'text')));
    console.log(
      JSON.stringify({
        provider: 'test double only; no Workers AI call',
        runtimeConnections: new Set(pids).size,
        accepted: 33,
        rejected: 7,
        exactCap: 10000,
        cacheProviderCalls: 2,
        cacheHitIncrement: 0,
        roleSwitchIncrement: 70,
        dateGuards: 'PASS',
        directTableAccess: 'DENIED',
        untrustedFunctionAccess: 'DENIED',
      }),
    );
  } finally {
    await runtime.end();
    await admin.end();
  }
});
