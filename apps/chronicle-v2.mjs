import { createHash } from 'node:crypto';
const now = '2026-12-28';
const STOP = new Set(
  'a an the of to or and for on in is be was are how what should can do i me my our as with at'.split(
    ' ',
  ),
);
export const tokens = (s) =>
  (
    String(s)
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || []
  ).filter((t) => !STOP.has(t));
export function embed(text) {
  const v = Array(128).fill(0);
  for (const t of tokens(text)) {
    const h = createHash('sha256').update(t).digest();
    v[h.readUInt32BE(0) % v.length] += h[4] & 1 ? 1 : -1;
  }
  const n = Math.hypot(...v);
  return n ? v.map((x) => x / n) : v;
}
const mk = (
  id,
  tenant,
  groups,
  topic,
  text,
  from,
  to,
  knownFrom,
  knownTo = null,
  authority = 'approved',
) => ({
  id,
  tenant,
  groups,
  topic,
  text,
  validFrom: from,
  validTo: to,
  knownFrom,
  knownTo,
  authority,
  source: 'BUNDLED FIXTURE',
  version: id,
  embedding: embed(text),
});
export const fixtures = Object.freeze([
  mk(
    'travel-2025',
    'demo',
    ['finance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $220 per night.',
    '2025-01-01',
    '2026-01-01',
    '2025-01-01',
  ),
  mk(
    'travel-2026-original',
    'demo',
    ['finance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $250 per night.',
    '2026-01-01',
    null,
    '2026-01-01',
    '2026-05-01',
  ),
  mk(
    'travel-2026-corrected',
    'demo',
    ['finance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $240 per night.',
    '2026-01-01',
    null,
    '2026-05-01',
  ),
  mk(
    'travel-draft',
    'demo',
    ['finance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $800 per night.',
    '2026-01-01',
    null,
    '2026-06-01',
    null,
    'draft',
  ),
  mk(
    'purchase',
    'demo',
    ['finance'],
    'purchase',
    'Purchasing procurement approval requires two finance reviewers for expenditures above $50,000.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'privacy',
    'demo',
    ['privacy'],
    'privacy',
    'Personal data breach notification must be reviewed by the privacy officer.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'other-travel',
    'other',
    ['finance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $999 per night.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'retention',
    'demo',
    ['legal'],
    'retention',
    'Signed contracts are retained for seven years.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
]);
const strictDate = (x) =>
  typeof x === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
const covers = (x, lo, hi) =>
  strictDate(lo) && (!hi || strictDate(hi)) && lo <= x && (!hi || x < hi);
export const digest = (s) => createHash('sha256').update(s).digest('hex');
export function eligible(d, auth, v, k) {
  return (
    d.tenant === auth.tenant &&
    Array.isArray(d.groups) &&
    d.groups.some((x) => auth.groups.includes(x)) &&
    d.authority === 'approved' &&
    covers(v, d.validFrom, d.validTo) &&
    covers(k, d.knownFrom, d.knownTo)
  );
}
function bm25(query, docs) {
  const q = [...new Set(tokens(query))],
    ts = docs.map((d) => tokens(d.text));
  const avg = ts.reduce((a, b) => a + b.length, 0) / Math.max(ts.length, 1) || 1;
  return docs
    .map((d, i) => {
      let score = 0,
        matched = 0;
      for (const term of q) {
        const df = ts.filter((t) => t.includes(term)).length;
        const tf = ts[i].filter((t) => t === term).length;
        if (tf) {
          matched++;
          score +=
            (Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)) * tf * 2.2) /
            (tf + 1.2 * (0.25 + (0.75 * ts[i].length) / avg));
        }
      }
      return { id: d.id, score, coverage: matched / Math.max(q.length, 1) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
export function rank(query, docs) {
  const lexical = bm25(query, docs);
  const q = embed(query);
  const semantic = docs
    .map((d) => ({
      id: d.id,
      score: Number.isFinite(d.cosine)
        ? d.cosine
        : embed(d.text).reduce((s, x, i) => s + x * q[i], 0),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const scores = new Map();
  for (const list of [lexical, semantic])
    list.forEach((r, i) => scores.set(r.id, (scores.get(r.id) || 0) + 1 / (60 + i + 1)));
  return [...scores]
    .map(([id, rrf]) => ({
      id,
      rrf,
      coverage: lexical.find((r) => r.id === id)?.coverage || 0,
      bm25: lexical.find((r) => r.id === id)?.score || 0,
      cosine: semantic.find((r) => r.id === id)?.score || 0,
    }))
    .sort((a, b) => b.rrf - a.rrf || a.id.localeCompare(b.id));
}
const limits = [
  'Evidence retrieval, not legal advice or a generated authoritative answer.',
  'Bundled policy content and identities are fictional. Feature-hashed ' +
    'lexical vectors are not pretrained semantic embeddings.',
  'RRF combines rank positions; score is not a probability of correctness. Optional Cohere reranking disabled.',
];
const abstain = (reason, details = {}, metrics = {}) => ({
  decision: 'ABSTAIN',
  summary: reason,
  metrics,
  details,
  limitations: limits,
});
export async function run(input = {}, ctx = {}) {
  const query = input.query ?? 'overnight hotel accommodation reimbursement cap';
  const validAt = input.validAt ?? now,
    knownAt = input.knownAt ?? now;
  if (
    typeof query !== 'string' ||
    query.length > 500 ||
    !tokens(query).length ||
    !strictDate(validAt) ||
    !strictDate(knownAt)
  )
    return abstain('Invalid query or date');
  // Demo tenant fixed server-side. Do not accept tenant/roles from request JSON.
  const auth = ctx.auth ?? { tenant: 'demo', groups: ['finance'] };
  if (!auth || typeof auth.tenant !== 'string' || !Array.isArray(auth.groups))
    return abstain('No verified identity');
  let candidates, mode;
  if (ctx.chronicleSearch) {
    if (!ctx.auth) return abstain('Database search requires verified server identity');
    try {
      candidates = await ctx.chronicleSearch({
        query,
        vector: embed(query),
        validAt,
        knownAt,
      });
      mode = 'DATABASE';
    } catch {
      return abstain('Database retrieval unavailable; no cross-mode fallback');
    }
  } else {
    candidates = fixtures;
    mode = 'BUNDLED FIXTURE';
  }
  if (!Array.isArray(candidates) || candidates.length > 1000)
    return abstain('Unusable retrieval result');
  const docs = candidates.filter((d) => eligible(d, auth, validAt, knownAt));
  const ranks = rank(query, docs),
    best = ranks[0];
  const metrics = {
    eligibleEvidence: docs.length,
    rankedEvidence: ranks.length,
    coverage: best?.coverage ?? 0,
    rrf: best?.rrf ?? 0,
  };
  if (!best || best.coverage < 0.55 || best.bm25 <= 0)
    return abstain('Insufficient authorized evidence', { mode, validAt, knownAt }, metrics);
  const d = docs.find((x) => x.id === best.id);
  // Conflicting contemporaneous approved evidence is not resolved by score order.
  if (docs.some((x) => x.topic === d.topic && x.id !== d.id && x.text !== d.text))
    return abstain(
      'Multiple conflicting approved records for the same topic',
      { mode, validAt, knownAt },
      metrics,
    );
  if (ranks[1] && best.rrf - ranks[1].rrf < 0.0003 && ranks[1].coverage >= 0.55)
    return abstain('Ambiguous evidence ranking', { mode, validAt, knownAt }, metrics);
  return {
    decision: 'EVIDENCE',
    summary: d.text,
    metrics,
    details: {
      mode,
      validAt,
      knownAt,
      citation: {
        id: d.id,
        source: d.source,
        version: d.version,
        validFrom: d.validFrom,
        validTo: d.validTo,
        knownFrom: d.knownFrom,
        knownTo: d.knownTo,
        sha256: digest(d.text),
        extract: d.text,
      },
      ranking: ranks.slice(0, 5),
    },
    limitations: limits,
  };
}
