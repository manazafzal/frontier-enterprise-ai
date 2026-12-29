import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BGE_M3,
  createBgeM3Embedder,
  createKvEmbeddingCache,
  createBindingBudgetStore,
  createBudgetServiceHandler,
  NEURONS_PER_TEXT_RESERVATION,
} from '../bge-m3.mjs';

const now = Date.parse('2026-12-29T12:00:00Z');
const clock = () => now;
const scope = { tenant: 'demo', role: 'public' };
const v = () => [1, ...Array(1023).fill(0)];
function controls() {
  const calls = [];
  const reservations = [];
  const entries = new Map();
  let used = 0;
  const ai = {
    async run(model, input) {
      calls.push({ model, input });
      return { shape: [input.text.length, 1024], data: input.text.map(v) };
    },
  };
  const store = {
    async reserve(r) {
      reservations.push(r);
      if (used + r.neurons > 10000) return { accepted: false, day: r.day, used };
      used += r.neurons;
      return { accepted: true, day: r.day, used };
    },
  };
  const cache = {
    async get(k) {
      return entries.get(k);
    },
    async put(k, x) {
      entries.set(k, x);
    },
  };
  return {
    ai,
    store,
    cache,
    calls,
    reservations,
    entries,
    clock,
    get used() {
      return used;
    },
  };
}
test('disabled and missing durable dependencies return lexical-only without inference', async () => {
  const c = controls();
  for (const opts of [
    { ...c },
    { ...c, enabled: true, store: null },
    { ...c, enabled: true, cache: null },
  ]) {
    const r = await createBgeM3Embedder(opts).embed(['a demo'], scope);
    assert.equal(r.vectors, null);
    assert.equal(r.mode, 'BM25_ONLY');
    assert.equal(r.model, null);
  }
  assert.equal(c.calls.length, 0);
  assert.equal(c.reservations.length, 0);
});
test('valid dense binding response, exact model and conservative reserve; cached rerun costs zero', async () => {
  const c = controls();
  const adapter = createBgeM3Embedder({ ...c, enabled: true });
  const first = await adapter.embed(['a', 'b', 'a'], scope);
  assert.equal(first.mode, 'BGE-M3');
  assert.equal(first.vectors.length, 3);
  assert.equal(first.reservedNeurons, 2 * NEURONS_PER_TEXT_RESERVATION);
  assert.equal(c.calls[0].model, BGE_M3);
  assert.deepEqual(c.calls[0].input, { text: ['a', 'b'] });
  assert.deepEqual(c.reservations[0], { day: '2026-12-29', neurons: 140 });
  assert.deepEqual(first.vectors[0], first.vectors[2]);
  const second = await adapter.embed(['a', 'b', 'a'], scope);
  assert.equal(second.cacheHits, 3);
  assert.equal(second.reservedNeurons, 0);
  assert.equal(c.calls.length, 1);
  assert.equal(c.reservations.length, 1);
  assert.equal(
    [...c.entries.values()].some((row) => Object.hasOwn(row, 'text')),
    false,
  );
});
test('scope changes use different cache namespace; untrusted tenant or role denied', async () => {
  const c = controls();
  const adapter = createBgeM3Embedder({ ...c, enabled: true });
  await adapter.embed(['same text'], scope);
  const second = await adapter.embed(['same text'], { tenant: 'demo', role: 'compliance' });
  assert.equal(second.cacheHits, 0);
  assert.equal(c.entries.size, 2);
  for (const invalid of [
    { tenant: 'real', role: 'compliance' },
    { tenant: 'demo', role: 'admin' },
  ]) {
    assert.equal((await adapter.embed(['a'], invalid)).mode, 'BM25_ONLY');
  }
  assert.equal(c.calls.length, 2);
});
test('budget exhaustion denies provider; no retry, no hidden fallback vectors', async () => {
  const c = controls();
  c.store.reserve = async ({ day }) => ({ accepted: false, day, used: 9940 });
  const r = await createBgeM3Embedder({ ...c, enabled: true }).embed(['a'], scope);
  assert.equal(r.mode, 'BM25_ONLY');
  assert.equal(r.vectors, null);
  assert.equal(c.calls.length, 0);
});
test('invalid budget results and UTC mismatch do not call provider', async () => {
  for (const bad of [
    null,
    { accepted: true, used: 70, day: '2026-12-30' },
    { accepted: true, used: 10001, day: '2026-12-29' },
    { accepted: true, used: 0, day: '2026-12-29' },
  ]) {
    const c = controls();
    c.store.reserve = async () => bad;
    const r = await createBgeM3Embedder({ ...c, enabled: true }).embed(['a'], scope);
    assert.equal(r.mode, 'BM25_ONLY');
    assert.equal(c.calls.length, 0);
  }
});
test('rollover guard before reservation and after reservation; reservation never refunded', async () => {
  const c = controls();
  let a = createBgeM3Embedder({
    ...c,
    enabled: true,
    clock: () => Date.parse('2026-12-29T23:56:00Z'),
  });
  assert.equal((await a.embed(['a'], scope)).reason, 'UTC_DAY_BOUNDARY');
  assert.equal(c.reservations.length, 0);
  let i = 0;
  a = createBgeM3Embedder({ ...c, enabled: true, clock: () => (i++ ? now + 86400000 : now) });
  const r = await a.embed(['a'], scope);
  assert.equal(r.reason, 'UTC_DAY_BOUNDARY');
  assert.equal(r.reservedNeurons, 70);
  assert.equal(c.calls.length, 0);
});
test('provider rejects or malformed shapes never cache fabricated semantic vectors', async () => {
  for (const bad of [
    { data: [[1, 2]] },
    { shape: [1, 1024], data: [Array(1024).fill(0)] },
    { data: [Array(1024).fill(Infinity)] },
    { shape: [2, 1024], data: [v()] },
    { request_id: 'queued' },
    Error('failure'),
  ]) {
    const c = controls();
    c.ai.run = async () => {
      c.calls.push(1);
      if (bad instanceof Error) throw bad;
      return bad;
    };
    const r = await createBgeM3Embedder({ ...c, enabled: true }).embed(['a'], scope);
    assert.equal(r.mode, 'BM25_ONLY');
    assert.equal(r.vectors, null);
    assert.equal(r.reservedNeurons, 70);
    assert.equal(c.entries.size, 0);
    assert.equal(c.calls.length, 1);
    assert.equal(c.reservations.length, 1);
  }
});
test('invalid input bounds and corrupted cache do not bypass validation', async () => {
  const c = controls();
  const a = createBgeM3Embedder({ ...c, enabled: true });
  for (const invalid of [[], [Array(1025).fill('😀').join('')], Array(33).fill('a'), [' ']]) {
    assert.equal((await a.embed(invalid, scope)).mode, 'BM25_ONLY');
  }
  assert.equal(c.calls.length, 0);
  await a.embed(['a'], scope);
  const [key] = c.entries.keys();
  c.entries.get(key).role = 'compliance';
  const r = await a.embed(['a'], scope);
  assert.equal(r.cacheHits, 0);
  assert.equal(c.calls.length, 2);
});
test('KV cache adapter uses role-scoped digest via exact prefix, JSON and 1 day TTL', async () => {
  const log = [];
  const cache = createKvEmbeddingCache({
    async get(k, opts) {
      log.push(['get', k, opts]);
      return null;
    },
    async put(k, v, opts) {
      log.push(['put', k, JSON.parse(v), opts]);
    },
  });
  await cache.get('digest');
  await cache.put('digest', { vector: v() });
  assert.deepEqual(log[0], ['get', 'chronicle:embedding:digest', { type: 'json' }]);
  assert.deepEqual(log[1][3], { expirationTtl: 86400 });
});
test('internal binding validates dates, body size and route; fail closed malformed response', async () => {
  const c = controls();
  const handler = createBudgetServiceHandler(c.store);
  const binding = createBindingBudgetStore({
    fetch: (u, options) => handler(new Request(u, options)),
  });
  assert.deepEqual(await binding.reserve({ day: '2026-12-29', neurons: 70 }), {
    accepted: true,
    day: '2026-12-29',
    used: 70,
  });
  for (const day of ['garbage', '2026-02-30', '20261229']) {
    assert.equal(await binding.reserve({ day, neurons: 70 }), null);
  }
  assert.equal(c.reservations.length, 1);
  const oversize = await handler(
    new Request('https://chronicle-budget.internal/reserve', {
      method: 'POST',
      body: 'x'.repeat(1000),
    }),
  );
  assert.equal(oversize.status, 503);
  const malformed = createBudgetServiceHandler({
    async reserve() {
      return { accepted: true, day: 'invalid', used: 1 };
    },
  });
  const r = await malformed(
    new Request('https://chronicle-budget.internal/reserve', {
      method: 'POST',
      body: JSON.stringify({ day: '2026-12-29', neurons: 70 }),
    }),
  );
  assert.equal(r.status, 503);
});
test('provider response deadline fails lexical-only and preserves consumed reservation', async () => {
  const c = controls();
  c.ai.run = () => {
    c.calls.push(1);
    return new Promise(() => {});
  };
  const a = createBgeM3Embedder({ ...c, enabled: true, providerWaitMs: 5 });
  const r = await a.embed(['a'], scope);
  assert.equal(r.vectors, null);
  assert.equal(r.mode, 'BM25_ONLY');
  assert.equal(r.reservedNeurons, 70);
  assert.equal(c.calls.length, 1);
  assert.equal(c.reservations.length, 1);
});
