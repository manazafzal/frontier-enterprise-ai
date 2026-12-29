import { createHash, createHmac, randomUUID } from 'node:crypto';
import { demoRequest } from './chronicle-demo.mjs';
import {
  createBgeM3Embedder,
  createBindingBudgetStore,
  createKvEmbeddingCache,
} from './bge-m3.mjs';
const MAX_BODY = 8 * 1024 * 1024;
const SOURCES = {
  nvd: (u) =>
    u.origin === 'https://services.nvd.nist.gov' && u.pathname === '/rest/json/cves/2.0',
  'cisa-kev': (u) =>
    (u.origin === 'https://www.cisa.gov' &&
      u.pathname === '/sites/default/files/feeds/known_exploited_vulnerabilities.json') ||
    (u.origin === 'https://raw.githubusercontent.com' &&
      u.pathname === '/cisagov/kev-data/develop/known_exploited_vulnerabilities.json'),
  openfda: (u) => u.origin === 'https://api.fda.gov' && u.pathname === '/drug/event.json',
  'sec-edgar': (u) =>
    u.origin === 'https://data.sec.gov' &&
    /^\/api\/xbrl\/companyfacts\/CIK\d{10}\.json$/.test(u.pathname),
  nempulse: (u) =>
    u.origin === 'https://nempulse.com.au' &&
    /^\/api\/v1\/public\/(fleet|congestion|duids)$/.test(u.pathname),
  'open-meteo': (u) =>
    ['https://api.open-meteo.com', 'https://archive-api.open-meteo.com'].includes(u.origin) &&
    ['/v1/forecast', '/v1/archive'].includes(u.pathname),
};
const hash = (x) => createHash('sha256').update(x).digest('hex');
export function canonical(x) {
  if (x === null || typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map((v) => canonical(v ?? null)).join(',') + ']';
  return (
    '{' +
    Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canonical(x[k]))
      .join(',') +
    '}'
  );
}
export function sourceURL(source, url) {
  const id = source.toLowerCase().replaceAll('_', '-');
  const u = new URL(url);
  if (u.username || u.password || u.hash || !SOURCES[id]?.(u))
    throw Error('Source not allowed');
  return { id, u };
}
async function boundedJson(response, max = MAX_BODY) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('No response body');
  let n = 0,
    chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) throw Error('Response exceeds limit');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(n);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export function supabaseStore(env, transport = fetch) {
  const base = env.SUPABASE_URL,
    key = env.SUPABASE_SECRET_KEY;
  if (!base || !key) return null;
  const u = new URL(base);
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.supabase.co') || u.pathname !== '/')
    throw Error('Invalid database endpoint');
  const headers = {
    apikey: key,
    'content-type': 'application/json',
    ...(key.startsWith('eyJ') ? { authorization: 'Bearer ' + key } : {}),
  };
  async function rpc(path, opts = {}) {
    const resp = await transport(new URL('/rest/v1/' + path, u), {
      ...opts,
      headers: { ...headers, ...opts.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw Error('Database request failed ' + resp.status);
    return resp.status === 204 ? null : boundedJson(resp);
  }
  return {
    kind: 'SUPABASE',
    async chronicleSearchV2({ role, validAt, knownAt }) {
      return rpc('rpc/frontier_chronicle_demo_v2_fetch', {
        method: 'POST',
        body: JSON.stringify({ p_role: role, p_valid_at: validAt, p_known_at: knownAt }),
      });
    },
    async get(k) {
      const rows = await rpc(
        'api_cache?cache_key=eq.' +
          encodeURIComponent(k) +
          '&select=payload,fetched_at,expires_at',
      );
      return rows[0] ?? null;
    },
    async put(k, row) {
      await rpc('api_cache?on_conflict=cache_key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ cache_key: k, ...row }),
      });
    },
    async receipt(record) {
      await rpc('frontier_receipts', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(record),
      });
    },
    async consumeNonce(nonce) {
      try {
        await rpc('frontier_nonces', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ nonce }),
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
export function memoryStore() {
  let records = new Map(),
    nonces = new Set(),
    receipts = [];
  return {
    kind: 'LOCAL EPHEMERAL',
    async get(k) {
      return records.get(k);
    },
    async put(k, v) {
      records.set(k, v);
    },
    async receipt(r) {
      receipts.push(r);
    },
    async consumeNonce(n) {
      if (nonces.has(n)) return false;
      nonces.add(n);
      return true;
    },
    receipts,
  };
}
export function makeAdapter({
  env = {},
  store,
  transport = fetch,
  doWait = wait,
  mode = 'live',
  maxRequests = 24,
} = {}) {
  let count = 0,
    seen = [];
  const fetchJson = async (source, url, options = {}) => {
    const { id, u } = sourceURL(source, url);
    const key = hash(u.href),
      ttl = Math.min(
        86400,
        Math.max(300, Number(options.ttlSeconds ?? options.ttl ?? 3600) || 3600),
      );
    let stale = null;
    const cacheWarnings = [];
    const result = (data, status, at, extra = {}) => {
      const provenance = {
        status,
        source: id,
        url: u.href,
        fetchedAt: at,
        sha256: hash(canonical(data)),
        cache: store?.kind ?? 'NONE',
        ...(cacheWarnings.length ? { cacheWarnings: [...cacheWarnings] } : {}),
        ...extra,
      };
      seen.push(provenance);
      return { data, provenance };
    };
    if (mode === 'fixture') {
      if (options.fixture !== undefined)
        return result(options.fixture, 'BUNDLED FIXTURE', null);
      throw Error('Fixture mode: network disabled');
    }
    try {
      stale = await store?.get(key);
    } catch {
      // Report only a stable code: database errors may contain secrets.
      cacheWarnings.push('CACHE_READ_UNAVAILABLE');
    }
    if (stale && Date.parse(stale.expires_at) > Date.now())
      return result(stale.payload, 'CACHED LIVE', stale.fetched_at, { stale: false });
    const headers = {
      accept: 'application/json',
      'user-agent': 'Manaz Afzal enterprise research portfolio (hello@manazafzal.com.au)',
    };
    if (id === 'openfda' && env.FDA_API_KEY) u.searchParams.set('api_key', env.FDA_API_KEY);
    if (id === 'nvd' && env.NVD_API_KEY) headers.apiKey = env.NVD_API_KEY;
    let lastError = 'Source unavailable';
    for (let attempt = 0; attempt < 3; attempt++) {
      if (++count > maxRequests) {
        lastError = 'Source budget exceeded';
        break;
      }
      try {
        const res = await transport(u, {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });
        if (res.status === 429 || res.status >= 500) {
          const delay = Number(res.headers.get('retry-after'));
          if (Number.isFinite(delay) && delay > 8)
            throw Error('Upstream requested extended backoff');
          if (attempt < 2) {
            await doWait(
              Math.max(500 * 2 ** attempt, Number.isFinite(delay) ? delay * 1000 : 0),
            );
            continue;
          }
        }
        if (!res.ok) {
          lastError = 'Upstream HTTP ' + res.status;
          break;
        }
        const data = await boundedJson(
            res,
            Math.min(MAX_BODY, Number(options.maxBytes) || MAX_BODY),
          ),
          now = new Date().toISOString();
        try {
          await store?.put(key, {
            source: id,
            payload: data,
            fetched_at: now,
            expires_at: new Date(Date.now() + 1000 * ttl).toISOString(),
          });
        } catch {
          cacheWarnings.push('CACHE_WRITE_UNAVAILABLE');
        }
        // Never expose injected credential in provenance.
        if (id === 'openfda') u.searchParams.delete('api_key');
        return result(data, 'LIVE API', now);
      } catch (e) {
        lastError =
          e.message === 'Upstream requested extended backoff'
            ? e.message
            : 'Source transport or validation failed';
        if (lastError.includes('extended')) break;
        if (attempt < 2) await doWait(500 * 2 ** attempt);
      }
    }
    if (id === 'openfda') u.searchParams.delete('api_key');
    if (stale && Date.now() - Date.parse(stale.fetched_at) < 7 * 86400000)
      return result(stale.payload, 'CACHED LIVE', stale.fetched_at, {
        stale: true,
        reason: lastError,
      });
    if (options.fixture !== undefined)
      return result(options.fixture, 'BUNDLED FIXTURE', null, { reason: lastError });
    throw Error(lastError);
  };
  return { fetchJson, seen };
}
export async function execute(app, run, input, env = {}, opts = {}) {
  const store = opts.store ?? supabaseStore(env),
    adapter = makeAdapter({
      env,
      store,
      transport: opts.transport,
      doWait: opts.doWait,
      mode: opts.mode,
    });
  const start = Date.now(),
    id = randomUUID();
  const role = app === 'chronicle-v2' ? demoRequest(input) : null;
  let embedder;
  if (app === 'chronicle-v2') {
    try {
      embedder = createBgeM3Embedder({
        enabled: env.CHRONICLE_BGE_M3_ENABLED === '1',
        ai: env.AI,
        store: env.CHRONICLE_EMBEDDING_BUDGET
          ? createBindingBudgetStore(env.CHRONICLE_EMBEDDING_BUDGET)
          : null,
        cache: env.CHRONICLE_EMBEDDING_CACHE
          ? createKvEmbeddingCache(env.CHRONICLE_EMBEDDING_CACHE)
          : null,
      });
    } catch {
      // Invalid binding config: deterministic BM25 fallback, never unguarded AI.
    }
  }
  const output = await run(input, {
    ...adapter,
    ...(app === 'chronicle-v2' && role
      ? {
          demoRole: role.role,
          embedder,
          ...(store?.chronicleSearchV2
            ? {
                chronicleSearchV2: store.chronicleSearchV2.bind(store),
              }
            : store?.chronicleSearch
              ? {
                  // An older store is intentionally not a compatible v2 lookup.
                  chronicleSearchV2: async () => {
                    throw Error('Legacy search disabled');
                  },
                }
              : {}),
        }
      : {}),
    consumeNonce: store
      ? async ({ tenant, nonce }) => store.consumeNonce(tenant + ':' + nonce)
      : undefined,
  });
  const evidence = {
    id,
    app,
    at: new Date().toISOString(),
    inputHash: hash(canonical(input)),
    outputHash: hash(canonical(output)),
    sourceHashes: adapter.seen.map((x) => x.sha256),
  };
  let signature = null,
    persisted = false,
    persistenceStatus = 'SIGNING_NOT_CONFIGURED';
  if (env.AUDIT_HMAC_KEY) {
    signature = createHmac('sha256', env.AUDIT_HMAC_KEY)
      .update(canonical(evidence))
      .digest('hex');
    persistenceStatus = 'STORE_NOT_CONFIGURED';
    try {
      if (store) {
        await store.receipt({ id, app, created_at: evidence.at, evidence, signature });
        persisted = true;
        persistenceStatus = 'PERSISTED';
      }
    } catch {
      // A signed, unpersisted research receipt is not durable evidence.
      persistenceStatus = 'STORE_WRITE_UNAVAILABLE';
    }
  }
  return {
    app,
    execution: 'SERVER',
    durationMs: Date.now() - start,
    storage: store?.kind ?? 'NOT CONFIGURED',
    sources: adapter.seen,
    result: output,
    receipt: { ...evidence, signature, persisted, persistenceStatus },
  };
}
