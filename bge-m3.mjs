// Phase 6: a disabled-by-default, synthetic-only Workers AI binding adapter.
// The caller MUST filter ACL and dates and allowlist known demo text before calling.
export const BGE_M3 = '@cf/baai/bge-m3';
export const EMBEDDING_DIMENSIONS = 1024;
export const EMBEDDING_CACHE_VERSION = 'chronicle-bge-m3-dense-v1';
export const DAILY_NEURON_CAP = 10000;
// Published 2026-12-09 tariff: 1,075 neurons / million input tokens.
// Cloudflare documents a 60,000-token context. Reserve 70 neurons per unique text
// (ceil(60,000*1,075/1e6)=65, plus conservative headroom) before any binding call.
export const NEURONS_PER_TEXT_RESERVATION = 70;
const MAX_INPUTS = 32;
const MAX_TEXT_BYTES = 4096;
const CACHE_SECONDS = 86400;
const PROVIDER_WAIT_MS = 15000;
const MINUTE = 60 * 1000;
const ROLES = ['public', 'leasing', 'compliance'];
const DAY_MS = 86400000;
const encoder = new TextEncoder();

function dayAt(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function nearDayEnd(ms) {
  return DAY_MS - (ms % DAY_MS) <= 5 * MINUTE;
}
function validDay(value) {
  return (
    typeof value === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    dayAt(Date.parse(value)) === value
  );
}
async function boundedJson(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('Missing body');
  let n = 0;
  const chunks = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) {
      await reader.cancel();
      throw Error('Body limit');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(n);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
function scopeOK(s) {
  return s?.tenant === 'demo' && ROLES.includes(s.role);
}
function isGoodText(text) {
  return (
    typeof text === 'string' &&
    text.trim().length > 0 &&
    encoder.encode(text).length <= MAX_TEXT_BYTES
  );
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function cacheKey(text, scope) {
  return digest(
    JSON.stringify([EMBEDDING_CACHE_VERSION, BGE_M3, scope.tenant, scope.role, text]),
  );
}
function normalize(values) {
  if (
    !Array.isArray(values) ||
    values.length !== EMBEDDING_DIMENSIONS ||
    !values.every((x) => typeof x === 'number' && Number.isFinite(x))
  ) {
    return null;
  }
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm <= 0) return null;
  return values.map((x) => x / norm);
}
function fromCache(entry, key, scope) {
  if (
    !entry ||
    entry.key !== key ||
    entry.model !== BGE_M3 ||
    entry.version !== EMBEDDING_CACHE_VERSION ||
    entry.tenant !== scope.tenant ||
    entry.role !== scope.role
  )
    return null;
  return normalize(entry.vector);
}
async function runProvider(ai, texts, waitMs) {
  let timer;
  try {
    return await Promise.race([
      ai.run(BGE_M3, { text: texts }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Provider deadline exceeded')), waitMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function fromProvider(result, expected) {
  // Workers AI binding examples use {text:[...]}; standard dense embedding
  // output is shape + data. Never reinterpret a reranking, async ID or sparse output.
  if (!result || !Array.isArray(result.data) || result.data.length !== expected) return null;
  if (
    result.shape !== undefined &&
    (!Array.isArray(result.shape) ||
      result.shape.length !== 2 ||
      result.shape[0] !== expected ||
      result.shape[1] !== EMBEDDING_DIMENSIONS)
  )
    return null;
  const vectors = result.data.map(normalize);
  return vectors.every(Boolean) ? vectors : null;
}

export function createKvEmbeddingCache(kv) {
  if (typeof kv?.get !== 'function' || typeof kv?.put !== 'function') return null;
  return {
    get: async (key) => kv.get('chronicle:embedding:' + key, { type: 'json' }),
    put: async (key, value) =>
      kv.put('chronicle:embedding:' + key, JSON.stringify(value), {
        expirationTtl: CACHE_SECONDS,
      }),
  };
}

// Route-less internal service binding, never a public endpoint or caller-supplied URL.
export function createBindingBudgetStore(binding) {
  if (typeof binding?.fetch !== 'function') return null;
  return {
    reserve: async ({ neurons, day }) => {
      const response = await binding.fetch('https://chronicle-budget.internal/reserve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ neurons, day }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      return boundedJson(response, 1024);
    },
  };
}

// SQL connection must be independently authorized and private (e.g. a dedicated
// backend or Hyperdrive-compatible PG client). No service-role Data API fallback.
export function createPgEmbeddingStore(queryable) {
  if (typeof queryable?.query !== 'function') return null;
  return {
    reserve: async ({ neurons, day }) => {
      const { rows } = await queryable.query(
        'select * from chronicle_budget_private.reserve_neurons($1::date,$2::integer)',
        [day, neurons],
      );
      return rows?.length === 1 ? rows[0] : null;
    },
  };
}

// Private server/service binding adapter. Must have no Internet routes. Exposed
// on the service binding only; does not accept text, role, keys, model or budget override.
export function createBudgetServiceHandler(store) {
  return async (request) => {
    const url = new URL(request.url);
    if (
      request.method !== 'POST' ||
      url.hostname !== 'chronicle-budget.internal' ||
      url.pathname !== '/reserve' ||
      url.search
    ) {
      return Response.json({ error: 'Unavailable' }, { status: 404 });
    }
    try {
      const length = Number(request.headers.get('content-length') ?? 0);
      if (!Number.isFinite(length) || length < 0 || length > 256)
        throw Error('Invalid length');
      const payload = await boundedJson(request, 256);
      if (
        !validDay(payload?.day) ||
        !Number.isSafeInteger(payload?.neurons) ||
        payload.neurons < 1 ||
        payload.neurons > DAILY_NEURON_CAP ||
        Object.keys(payload).some((x) => x !== 'day' && x !== 'neurons')
      ) {
        return Response.json({ error: 'Invalid reservation' }, { status: 400 });
      }
      const result = await store.reserve(payload);
      const valid =
        result &&
        typeof result.accepted === 'boolean' &&
        validDay(result.day) &&
        (result.used === null ||
          (Number.isSafeInteger(result.used) &&
            result.used >= 0 &&
            result.used <= DAILY_NEURON_CAP));
      return valid
        ? Response.json(result)
        : Response.json({ error: 'Budget unavailable' }, { status: 503 });
    } catch {
      return Response.json({ error: 'Budget unavailable' }, { status: 503 });
    }
  };
}

export function createPgEmbeddingCache(queryable) {
  if (typeof queryable?.query !== 'function') return null;
  return {
    get: async (key) => {
      const { rows } = await queryable.query(
        'select chronicle_budget_private.get_embedding($1::text) as entry',
        [key],
      );
      return rows?.[0]?.entry ?? null;
    },
    put: async (key, value) =>
      queryable.query('select chronicle_budget_private.put_embedding($1::text,$2::jsonb)', [
        key,
        JSON.stringify(value),
      ]),
  };
}

export function createBgeM3Embedder({
  ai,
  store,
  cache,
  enabled = false,
  clock = Date.now,
  providerWaitMs = PROVIDER_WAIT_MS,
} = {}) {
  const waitMs = Number.isSafeInteger(providerWaitMs)
    ? Math.min(PROVIDER_WAIT_MS, Math.max(1, providerWaitMs))
    : PROVIDER_WAIT_MS;
  return {
    async embed(texts, scope) {
      let cacheHits = 0;
      let reservedNeurons = 0;
      const fallback = (reason) => ({
        vectors: null,
        mode: 'BM25_ONLY',
        model: null,
        reason,
        cacheHits,
        reservedNeurons,
      });
      if (!enabled || typeof ai?.run !== 'function') return fallback('AI_BINDING_DISABLED');
      if (typeof store?.reserve !== 'function') return fallback('DURABLE_BUDGET_UNCONFIGURED');
      if (typeof cache?.get !== 'function' || typeof cache?.put !== 'function') {
        return fallback('EMBEDDING_CACHE_UNCONFIGURED');
      }
      if (
        !scopeOK(scope) ||
        !Array.isArray(texts) ||
        !texts.length ||
        texts.length > MAX_INPUTS ||
        !texts.every(isGoodText)
      ) {
        return fallback('INVALID_DEMO_INPUT');
      }
      try {
        const keys = await Promise.all(texts.map((text) => cacheKey(text, scope)));
        const unique = new Map(keys.map((key, index) => [key, texts[index]]));
        const byKey = new Map();
        const misses = [];
        for (const [key, text] of unique) {
          const vector = fromCache(await cache.get(key), key, scope);
          if (vector) byKey.set(key, vector);
          else misses.push({ key, text });
        }
        cacheHits = keys.filter((key) => byKey.has(key)).length;
        if (misses.length) {
          const before = clock();
          if (!Number.isSafeInteger(before) || nearDayEnd(before))
            return fallback('UTC_DAY_BOUNDARY');
          const day = dayAt(before);
          const neurons = misses.length * NEURONS_PER_TEXT_RESERVATION;
          const budget = await store.reserve({ day, neurons });
          if (!budget || budget.accepted !== true)
            return fallback('BUDGET_EXHAUSTED_OR_UNAVAILABLE');
          // A reservation is consumed even if binding fails, response is malformed,
          // the provider times out, or the UTC day changes before submission.
          reservedNeurons = neurons;
          if (
            budget.day !== day ||
            !Number.isSafeInteger(budget.used) ||
            budget.used < neurons ||
            budget.used > DAILY_NEURON_CAP
          ) {
            return fallback('INVALID_BUDGET_RESERVATION');
          }
          const after = clock();
          if (!Number.isSafeInteger(after) || dayAt(after) !== day || nearDayEnd(after)) {
            return fallback('UTC_DAY_BOUNDARY');
          }
          // No retry, async queue or refund. No arbitrary provider/model choice.
          const result = await runProvider(
            ai,
            misses.map((x) => x.text),
            waitMs,
          );
          const vectors = fromProvider(result, misses.length);
          if (!vectors) return fallback('BGE_M3_RESPONSE_INVALID');
          for (let i = 0; i < misses.length; i++) {
            const { key } = misses[i];
            const vector = vectors[i];
            byKey.set(key, vector);
            await cache.put(key, {
              key,
              tenant: scope.tenant,
              role: scope.role,
              model: BGE_M3,
              version: EMBEDDING_CACHE_VERSION,
              vector,
            });
          }
        }
        return {
          vectors: keys.map((key) => byKey.get(key)),
          mode: 'BGE-M3',
          model: BGE_M3,
          reason: misses.length ? 'BINDING_RESPONSE_VALIDATED' : 'ROLE_SCOPED_CACHE_HIT',
          cacheHits,
          reservedNeurons,
        };
      } catch {
        // Never expose underlying provider errors, text, keys or credentials.
        return fallback('EMBEDDING_DEPENDENCY_UNAVAILABLE');
      }
    },
  };
}
