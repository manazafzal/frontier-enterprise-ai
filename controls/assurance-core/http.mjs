export const MAX_BODY = 8 * 1024 * 1024;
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
export function sourceURL(source, url) {
  const id = source.toLowerCase().replaceAll('_', '-');
  const u = new URL(url);
  if (u.username || u.password || u.hash || !SOURCES[id]?.(u))
    throw Error('Source not allowed');
  return { id, u };
}
export async function boundedJson(response, max = MAX_BODY) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('No response body');
  let n = 0,
    chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) throw Object.assign(Error('Response exceeds limit'), {code: 'UPSTREAM_LIMIT'});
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
