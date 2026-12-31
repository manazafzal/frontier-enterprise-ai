import { boundedJson } from './controls/assurance-core/http.mjs';
import { unavailable } from './controls/assurance-core/nonce.mjs';
export function bridgeStore(env, transport = fetch) {
  if (!env.FRONTIER_DB_BRIDGE || !env.FRONTIER_BRIDGE_TOKEN) return null;
  const base = new URL(env.FRONTIER_DB_BRIDGE);
  if (
    base.protocol !== 'https:' ||
    !base.hostname.endsWith('.supabase.co') ||
    base.pathname !== '/functions/v1/frontier-bridge' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw Error('Invalid bridge endpoint');
  async function call(body) {
    const r = await transport(base, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-frontier-bridge': env.FRONTIER_BRIDGE_TOKEN,
        ...(env.FRONTIER_PUBLISHABLE_KEY ? { apikey: env.FRONTIER_PUBLISHABLE_KEY } : {}),
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw Error('Database bridge unavailable ' + r.status);
    return boundedJson(r);
  }
  return {
    kind: 'SUPABASE POSTGRES (server bridge)',
    async chronicleSearchV2({ role, validAt, knownAt }) {
      return (await call({ op: 'chronicle_demo_v2', role, validAt, knownAt })).rows;
    },
    async health() {
      return (await call({ op: 'health' })).healthy === true;
    },
    async get(k) {
      return (await call({ op: 'get', key: k })).row;
    },
    async put(k, row) {
      if (!(await call({ op: 'put', key: k, row })).ok) throw Error('Database write failed');
    },
    async receipt(record) {
      if (!(await call({ op: 'receipt', record })).ok) throw Error('Receipt not persisted');
    },
    async consumeNonce(nonce) {
      try {
        const result = await call({op: 'consume', nonce});
        if (result?.accepted === true) return true;
        if (result?.accepted === false && result?.reason !== 'STORE_UNAVAILABLE')
          return {accepted: false, reason: 'REPLAY_DETECTED'};
        return unavailable();
      } catch {
        return unavailable();
      }
    },
  };
}
