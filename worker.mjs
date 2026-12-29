import { bridgeStore } from './bridge-store.mjs';
import { execute, supabaseStore, memoryStore } from './server-core.mjs';
import { run as patchproof } from './apps/patchproof.mjs';
import { run as adversesignal } from './apps/adversesignal.mjs';
import { run as filingverifier } from './apps/filingverifier.mjs';
import { run as firewall } from './apps/mcp-firewall.mjs';
import { run as evaldiff } from './apps/release-gate-review.mjs';
import { run as chronicle } from './apps/chronicle-v2.mjs';
import { run as gridshift } from './apps/gridshift-live.mjs';
import { run as ledgertrace } from './apps/ledgertrace.mjs';
import { run as causalguard } from './apps/causalguard.mjs';
const APPS = {
  patchproof: patchproof,
  adversesignal: adversesignal,
  filingverifier: filingverifier,
  'mcp-firewall': firewall,
  evaldiff: evaldiff,
  'chronicle-v2': chronicle,
  'gridshift-live': gridshift,
  causalguard: causalguard,
  ledgertrace: ledgertrace,
};
const headers = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers });
function edgeStore(origin, cache) {
  return {
    kind: 'EDGE CACHE (temporary; Supabase not connected)',
    async get(k) {
      const r = await cache.match(origin + '/api/frontier/cache/' + k);
      return r ? await r.json() : null;
    },
    async put(k, v) {
      await cache.put(
        origin + '/api/frontier/cache/' + k,
        new Response(JSON.stringify(v), {
          headers: {
            'cache-control': 'public, max-age=604800',
            'content-type': 'application/json',
          },
        }),
      );
    },
    async receipt() {
      throw Error('No durable audit store');
    },
    async consumeNonce() {
      return false;
    },
  };
}
export async function handle(request, env = {}, options = {}) {
  const url = new URL(request.url),
    path = url.pathname;
  if (path === '/api/frontier/v1/health' && request.method === 'GET') {
    const bridge = bridgeStore(env);
    let database = 'NOT CONNECTED';
    if (bridge) {
      try {
        database = (await bridge.health())
          ? 'SUPABASE POSTGRES VERIFIED'
          : 'CONFIGURED / UNAVAILABLE';
      } catch {
        database = 'CONFIGURED / UNAVAILABLE';
      }
    }
    return json({
      service: 'Frontier',
      apps: Object.keys(APPS),
      database,
      audit: env.AUDIT_HMAC_KEY ? 'HMAC SIGNING CONFIGURED' : 'UNSIGNED',
      server: true,
    });
  }
  const match = path.match(/^\/api\/frontier\/v1\/run\/([a-z0-9-]+)$/);
  if (!match || !Object.hasOwn(APPS, match[1]))
    return json({ error: 'Unknown endpoint' }, 404);
  if (request.method !== 'POST') return json({ error: 'POST required' }, 405);
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin)
    return json({ error: 'Origin rejected' }, 403);
  if (!options.local && !env.RUN_LIMITER)
    return json({ error: 'Rate limiter unavailable; fail closed' }, 503);
  if (env.RUN_LIMITER) {
    const key = request.headers.get('cf-connecting-ip') || 'unknown';
    if (!(await env.RUN_LIMITER.limit({ key })).success)
      return json({ error: 'Too many requests; wait one minute' }, 429);
  }
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return json({ error: 'JSON required' }, 415);
  let input;
  try {
    const reader = request.body.getReader();
    let n = 0,
      parts = [];
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      n += r.value.length;
      if (n > 524288) {
        await reader.cancel();
        return json({ error: 'Input exceeds 512 KiB' }, 413);
      }
      parts.push(r.value);
    }
    const b = new Uint8Array(n);
    let o = 0;
    for (const p of parts) {
      b.set(p, o);
      o += p.length;
    }
    input = JSON.parse(new TextDecoder().decode(b));
    if (!input || Array.isArray(input) || typeof input !== 'object') throw Error('bad input');
  } catch {
    return json({ error: 'Invalid JSON object' }, 400);
  }
  // Public interface uses isolated demonstration identity only; no token issuance or real tool calls.
  const app = match[1],
    mode = input.mode === 'fixture' ? 'fixture' : 'live';
  if (
    !options.local &&
    mode === 'live' &&
    ['patchproof', 'filingverifier', 'adversesignal', 'gridshift-live'].includes(app)
  ) {
    if (!env.UPSTREAM_LIMITER)
      return json({ error: 'Live upstream rate limiter not configured' }, 503);
    if (!(await env.UPSTREAM_LIMITER.limit({ key: 'global-' + app })).success)
      return json({ error: 'Public upstream budget reached; try again later' }, 429);
  }
  try {
    const store =
      options.store ??
      bridgeStore(env) ??
      supabaseStore(env) ??
      (typeof caches !== 'undefined' && caches.default
        ? edgeStore(url.origin, caches.default)
        : null);
    return json(
      await execute(app, APPS[app], input, env, {
        store,
        mode,
        transport: options.transport,
        doWait: options.doWait,
      }),
    );
  } catch {
    return json({ error: 'Execution rejected or unavailable; review input and retry' }, 422);
  }
}
export default { fetch: handle };
