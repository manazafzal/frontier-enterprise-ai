// Service-to-service only. The SHA256 verifier is injected at deployment;
// plaintext bearer credential is generated and held only by the Worker secret store.
const EXPECTED_HASH = '__BRIDGE_TOKEN_SHA256__';
const MAX_BYTES = 9 * 1024 * 1024;
const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const digest = async (s: string) =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
function same(a: string, b: string) {
  let z = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    z |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return z === 0;
}
const respond = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
const hashRE = /^[0-9a-f]{64}$/;
const idRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const apps = new Set([
  'patchproof',
  'adversesignal',
  'filingverifier',
  'mcp-firewall',
  'evaldiff',
  'chronicle-v2',
  'gridshift-live',
  'causalguard',
  'ledgertrace',
]);
const sources = new Set(['nvd', 'cisa-kev', 'openfda', 'sec-edgar', 'nempulse', 'open-meteo']);
Deno.serve(async (req) => {
  if (req.method !== 'POST') return respond({ error: 'method' }, 405);
  const token = req.headers.get('x-frontier-bridge') ?? '';
  if (!hashRE.test(token) || !same(await digest(token), EXPECTED_HASH))
    return respond({ error: 'unauthorized' }, 401);
  let data;
  try {
    const reader = req.body?.getReader();
    if (!reader) throw Error();
    let n = 0;
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_BYTES) {
        await reader.cancel();
        return respond({ error: 'body limit' }, 413);
      }
      parts.push(value);
    }
    let bytes = new Uint8Array(n);
    let i = 0;
    for (const p of parts) {
      bytes.set(p, i);
      i += p.length;
    }
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return respond({ error: 'invalid JSON' }, 400);
  }
  let key: string | undefined;
  try {
    key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
  } catch {
    /* legacy fallback */
  }
  key = key ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const base = Deno.env.get('SUPABASE_URL');
  if (!key || !base) return respond({ error: 'database auth missing' }, 503);
  const headers: Record<string, string> = {
    apikey: key,
    'content-type': 'application/json',
    ...(key.startsWith('eyJ') ? { authorization: 'Bearer ' + key } : {}),
  };
  async function rest(path: string, init: RequestInit = {}) {
    const r = await fetch(base + '/rest/v1/' + path, {
      ...init,
      headers: { ...headers, ...init.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error('db ' + r.status);
    const body = await r.text();
    return body ? JSON.parse(body) : null;
  }
  try {
    if (data.op === 'health') {
      const rows = await rest('frontier_receipts?select=id&limit=1');
      return respond({ healthy: Array.isArray(rows) });
    }
    if (data.op === 'get' && hashRE.test(data.key)) {
      const rows = await rest(
        'api_cache?cache_key=eq.' + data.key + '&select=payload,fetched_at,expires_at',
      );
      return respond({ row: rows[0] ?? null });
    }
    if (
      data.op === 'put' &&
      hashRE.test(data.key) &&
      sources.has(data.row?.source) &&
      data.row?.payload !== undefined
    ) {
      const t = Date.parse(data.row.fetched_at),
        e = Date.parse(data.row.expires_at);
      if (
        !Number.isFinite(t) ||
        !Number.isFinite(e) ||
        Math.abs(t - Date.now()) > 600000 ||
        e < t ||
        e - t > 86400000
      )
        return respond({ error: 'invalid cache time' }, 400);
      await rest('rpc/frontier_cache_put', {
        method: 'POST',
        body: JSON.stringify({
          p_key: data.key,
          p_source: data.row.source,
          p_payload: data.row.payload,
          p_fetched: new Date(t).toISOString(),
          p_expires: new Date(e).toISOString(),
        }),
      });
      return respond({ ok: true });
    }
    if (data.op === 'chronicle_demo_v2') {
      const date = (x: unknown) =>
        typeof x === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(x) &&
        Number.isFinite(Date.parse(x)) &&
        new Date(x).toISOString().slice(0, 10) === x;
      if (
        Object.keys(data).some((k) => !['op', 'role', 'validAt', 'knownAt'].includes(k)) ||
        !['public', 'leasing', 'compliance'].includes(data.role) ||
        !date(data.validAt) ||
        !date(data.knownAt)
      )
        return respond({ error: 'invalid scoped demo request' }, 400);
      // Only the new scoped synthetic RPC, never legacy 128-vector search.
      const rows = await rest('rpc/frontier_chronicle_demo_v2_fetch', {
        method: 'POST',
        body: JSON.stringify({
          p_role: data.role,
          p_valid_at: data.validAt,
          p_known_at: data.knownAt,
        }),
      });
      return respond({ rows });
    }
    if (data.op === 'receipt') {
      const r = data.record ?? {},
        e = r.evidence ?? {};
      if (
        !idRE.test(r.id) ||
        !apps.has(r.app) ||
        !hashRE.test(r.signature) ||
        e.id !== r.id ||
        e.app !== r.app ||
        e.at !== r.created_at ||
        !hashRE.test(e.inputHash) ||
        !hashRE.test(e.outputHash) ||
        !Array.isArray(e.sourceHashes) ||
        e.sourceHashes.length > 24 ||
        !e.sourceHashes.every((s: string) => hashRE.test(s)) ||
        Object.keys(e).some(
          (k) => !['id', 'app', 'at', 'inputHash', 'outputHash', 'sourceHashes'].includes(k),
        ) ||
        Math.abs(Date.parse(r.created_at) - Date.now()) > 600000
      )
        return respond({ error: 'invalid receipt' }, 400);
      await rest('frontier_receipts', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: r.id,
          app: r.app,
          created_at: r.created_at,
          evidence: e,
          signature: r.signature,
        }),
      });
      return respond({ ok: true });
    }
    if (data.op === 'consume' && typeof data.nonce === 'string' && data.nonce.length <= 256) {
      const r = await fetch(base + '/rest/v1/frontier_nonces', {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({ nonce: data.nonce }),
      });
      if (r.status === 409) return respond({ accepted: false });
      if (!r.ok) throw Error('nonce');
      return respond({ accepted: true });
    }
    return respond({ error: 'invalid operation' }, 400);
  } catch {
    return respond({ error: 'database operation failed' }, 502);
  }
});
