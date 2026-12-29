import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAdapter, sourceURL, memoryStore, execute, canonical } from '../server-core.mjs';
const url = 'https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=CVE-2021-44228';
test('rejects arbitrary destinations, credentials and fake source', () => {
  for (const u of [
    'https://127.0.0.1/',
    'https://services.nvd.nist.gov.evil.com/rest/json/cves/2.0',
    'https://user@services.nvd.nist.gov/rest/json/cves/2.0',
    'https://services.nvd.nist.gov/other',
  ])
    assert.throws(() => sourceURL('nvd', u));
  assert.throws(() => sourceURL('fake', url));
});
test('live then cached, with same source digest', async () => {
  let n = 0;
  const a = makeAdapter({
    store: memoryStore(),
    transport: async () => {
      n++;
      return Response.json({ x: 1 });
    },
  });
  const x = await a.fetchJson('nvd', url),
    y = await a.fetchJson('nvd', url);
  assert.equal(n, 1);
  assert.equal(x.provenance.status, 'LIVE API');
  assert.equal(y.provenance.status, 'CACHED LIVE');
  assert.equal(x.provenance.sha256, y.provenance.sha256);
});
test('cache read/write failures are declared, never leak database errors or fabricate cache', async () => {
  const secret = 'private test credential';
  const store = {
    kind: 'TEST',
    get: async () => {
      throw Error(secret);
    },
    put: async () => {
      throw Error(secret);
    },
  };
  const adapter = makeAdapter({ store, transport: async () => Response.json({ actual: 1 }) });
  const result = await adapter.fetchJson('nvd', url);
  assert.deepEqual(result.data, { actual: 1 });
  assert.equal(result.provenance.status, 'LIVE API');
  assert.deepEqual(result.provenance.cacheWarnings, [
    'CACHE_READ_UNAVAILABLE',
    'CACHE_WRITE_UNAVAILABLE',
  ]);
  assert.ok(!JSON.stringify(result).includes(secret));
  const unavailable = makeAdapter({
    store,
    transport: async () => {
      throw Error(secret);
    },
    doWait: async () => {},
  });
  const fixture = await unavailable.fetchJson('nvd', url, { fixture: { synthetic: 1 } });
  assert.equal(fixture.provenance.status, 'BUNDLED FIXTURE');
  assert.deepEqual(fixture.provenance.cacheWarnings, ['CACHE_READ_UNAVAILABLE']);
  assert.ok(!JSON.stringify(fixture).includes(secret));
  await assert.rejects(
    unavailable.fetchJson('nvd', url),
    /Source transport or validation failed/,
  );
});
test('fixture is explicit; no upstream call', async () => {
  const a = makeAdapter({
    mode: 'fixture',
    transport: () => {
      throw Error('unexpected');
    },
  });
  assert.equal(
    (await a.fetchJson('nvd', url, { fixture: { x: 1 } })).provenance.status,
    'BUNDLED FIXTURE',
  );
  await assert.rejects(a.fetchJson('nvd', url));
});
test('429 retry + long retry-after refusal', async () => {
  let n = 0;
  const a = makeAdapter({
    doWait: async () => {},
    transport: async () =>
      ++n === 1
        ? new Response('', { status: 429, headers: { 'retry-after': '1' } })
        : Response.json({ x: 1 }),
  });
  assert.equal((await a.fetchJson('nvd', url)).provenance.status, 'LIVE API');
  assert.equal(n, 2);
  const b = makeAdapter({
    doWait: async () => {},
    transport: async () => new Response('', { status: 429, headers: { 'retry-after': '90' } }),
  });
  await assert.rejects(b.fetchJson('nvd', url), /backoff/);
});
test('receipt signed and stored only when configured', async () => {
  const store = memoryStore();
  const out = await execute(
    'test',
    async () => ({ decision: 'BLOCK' }),
    {},
    { AUDIT_HMAC_KEY: 'test-only' },
    { store },
  );
  assert.equal(out.receipt.persisted, true);
  assert.equal(out.receipt.persistenceStatus, 'PERSISTED');
  assert.equal(out.receipt.signature.length, 64);
  assert.equal(store.receipts.length, 1);
  assert.equal(await store.consumeNonce('x'), true);
  assert.equal(await store.consumeNonce('x'), false);
});
test('receipt persistence failure is explicit and never presented as durable', async () => {
  const store = {
    kind: 'TEST',
    receipt: async () => {
      throw Error('secret database URL');
    },
  };
  const out = await execute(
    'test',
    async () => ({ decision: 'BLOCK' }),
    {},
    { AUDIT_HMAC_KEY: 'test-only' },
    { store },
  );
  assert.equal(out.receipt.persisted, false);
  assert.equal(out.receipt.persistenceStatus, 'STORE_WRITE_UNAVAILABLE');
  assert.equal(out.receipt.signature.length, 64);
  assert.ok(!JSON.stringify(out).includes('secret database URL'));
  const unsigned = await execute(
    'test',
    async () => ({ decision: 'BLOCK' }),
    {},
    {},
    { store },
  );
  assert.equal(unsigned.receipt.persistenceStatus, 'SIGNING_NOT_CONFIGURED');
  assert.equal(unsigned.receipt.signature, null);
});
test('canonical object keys sorted', () =>
  assert.equal(canonical({ b: 1, a: [2] }), '{"a":[2],"b":1}'));
