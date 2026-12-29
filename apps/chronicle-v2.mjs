import { createHash } from 'node:crypto';
import { demoRequest, strictDate } from '../chronicle-demo.mjs';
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
  source = 'BUNDLED FIXTURE',
) =>
  Object.freeze({
    id,
    tenant,
    groups: Object.freeze(groups),
    topic,
    text,
    validFrom: from,
    validTo: to,
    knownFrom,
    knownTo,
    authority,
    source,
    version: id,
  });
export const fixtures = Object.freeze([
  mk(
    'public-inquiry',
    'demo',
    ['public'],
    'inquiry',
    'The fictional property office accepts commercial leasing inquiries through the public contact desk.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'oaic-app-1-adm',
    'demo',
    ['public'],
    'app-1-transparency',
    'OAIC guidance paraphrase: from 10 December 2026, covered entities must ' +
      'disclose categories of personal information and significant decisions made ' +
      'wholly by computers or directly and substantially informed by computers in ' +
      'their privacy policy. This applies when personal information is used and ' +
      'individual rights or interests may be significantly affected.',
    '2026-12-10',
    null,
    '2026-12-10',
    null,
    'approved',
    'https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-priva' +
      'cy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-pe' +
      'rsonal-information',
  ),
  mk(
    'lease-check',
    'demo',
    ['leasing'],
    'lease-check',
    'Commercial lease evidence checklist requires the signed lease and any executed amendment.',
    '2026-01-01',
    null,
    '2026-01-01',
  ),
  mk(
    'aml-file-review',
    'demo',
    ['compliance'],
    'aml-file-review',
    'Fictional AML onboarding file: compliance reviewer records verification and unresolved discrepancies.',
    '2026-07-01',
    null,
    '2026-07-01',
  ),

  mk(
    'supplier-review-a',
    'demo',
    ['compliance'],
    'supplier-review',
    'Supplier review interval is six months.',
    '2026-01-01',
    null,
    '2026-01-01',
  ),
  mk(
    'supplier-review-b',
    'demo',
    ['compliance'],
    'supplier-review',
    'Supplier review interval is twelve months.',
    '2026-01-01',
    null,
    '2026-01-01',
  ),
  mk(
    'travel-2025',
    'demo',
    ['compliance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $220 per night.',
    '2025-01-01',
    '2026-01-01',
    '2025-01-01',
  ),
  mk(
    'travel-2026-original',
    'demo',
    ['compliance'],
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
    ['compliance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $240 per night.',
    '2026-01-01',
    null,
    '2026-05-01',
  ),
  mk(
    'travel-draft',
    'demo',
    ['compliance'],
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
    ['compliance'],
    'purchase',
    'Purchasing procurement approval requires two finance reviewers for expenditures above $50,000.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'privacy',
    'demo',
    ['compliance'],
    'privacy',
    'Personal data breach notification must be reviewed by the privacy officer.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'other-travel',
    'other',
    ['compliance'],
    'travel',
    'Overnight hotel accommodation reimbursement cap is $999 per night.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
  mk(
    'retention',
    'demo',
    ['compliance'],
    'retention',
    'Signed contracts are retained for seven years.',
    '2025-01-01',
    null,
    '2025-01-01',
  ),
]);
const covers = (x, lo, hi) =>
  strictDate(lo) && (!hi || strictDate(hi)) && lo <= x && (!hi || x < hi);
export const digest = (s) => createHash('sha256').update(s).digest('hex');
export function eligible(d, auth, v, k) {
  return (
    d.tenant === auth.tenant &&
    Array.isArray(d.groups) &&
    d.groups.every((x) => ['public', 'leasing', 'compliance'].includes(x)) &&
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
const denseVectorsOK = (vectors, count) =>
  Array.isArray(vectors) &&
  vectors.length === count &&
  vectors.every(
    (v) =>
      Array.isArray(v) &&
      v.length === 1024 &&
      v.every(Number.isFinite) &&
      Number.isFinite(Math.hypot(...v)) &&
      Math.hypot(...v) > 0,
  );
function cosine(a, b) {
  const normA = Math.hypot(...a),
    normB = Math.hypot(...b);
  return a.reduce((v, x, i) => v + (x / normA) * (b[i] / normB), 0);
}
export function rank(query, docs, vectors = null) {
  const lexical = bm25(query, docs);
  // Never blend a feature-hashed vector or caller supplied precomputed score.
  const semantic = denseVectorsOK(vectors, docs.length + 1)
    ? docs
        .map((d, i) => ({ id: d.id, score: cosine(vectors[0], vectors[i + 1]) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    : [];
  const scores = new Map();
  for (const list of [lexical, semantic])
    list.forEach((r, i) => scores.set(r.id, (scores.get(r.id) || 0) + 1 / (60 + i + 1)));
  return [...scores]
    .map(([id, rrf]) => ({
      id,
      rrf,
      coverage: lexical.find((r) => r.id === id)?.coverage || 0,
      bm25: lexical.find((r) => r.id === id)?.score || 0,
      cosine: semantic.find((r) => r.id === id)?.score ?? null,
    }))
    .sort((a, b) => b.rrf - a.rrf || a.id.localeCompare(b.id));
}
export const defaultQuery = 'commercial leasing inquiries public contact desk';
// Exact synthetic query presets. Arbitrary pasted text is always BM25-only;
// that avoids inadvertently sending personal data to a provider.
export const syntheticQueries = Object.freeze([
  defaultQuery,
  'OAIC guidance privacy policy personal information significant decisions',
  'commercial lease evidence checklist signed lease amendment',
  'fictional AML onboarding file compliance reviewer verification',
  'overnight hotel accommodation reimbursement cap',
  'personal data breach notification',
  'purchasing procurement approval',
  'signed contracts retained',
  'supplier review interval',
]);
function trustedFixture(doc) {
  return (
    !!doc &&
    fixtures.some(
      (f) =>
        Object.keys(f).length === Object.keys(doc).length &&
        Object.keys(f).every((key) =>
          key === 'groups'
            ? Array.isArray(doc.groups) &&
              f.groups.length === doc.groups.length &&
              f.groups.every((g, i) => g === doc.groups[i])
            : Object.hasOwn(doc, key) && f[key] === doc[key],
        ),
    )
  );
}
const safeEmbeddingReasons = new Set([
  'AI_BINDING_DISABLED',
  'DURABLE_BUDGET_UNCONFIGURED',
  'EMBEDDING_CACHE_UNCONFIGURED',
  'BUDGET_EXHAUSTED_OR_UNAVAILABLE',
  'UTC_DAY_BOUNDARY',
  'BGE_M3_RESPONSE_INVALID',
  'EMBEDDING_DEPENDENCY_UNAVAILABLE',
  'INVALID_DEMO_INPUT',
  'INVALID_BUDGET_RESERVATION',
]);
const limits = [
  'Evidence retrieval, not legal advice or compliance certification.',
  'The selectable roles are fictional sandbox views, not authenticated enterprise access control.',
  'BGE-M3 requires configured binding and durable budget guard; offline retrieval is BM25 only.',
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
  const auth = demoRequest(input);
  // The worker also maps the role. No caller-supplied tenant or group array.
  if (!auth || (ctx.demoRole && ctx.demoRole !== auth.role))
    return abstain('Invalid demo role or forbidden request field');
  const query = input.query ?? defaultQuery;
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
  let candidates, mode;
  if (ctx.chronicleSearchV2 && input.mode !== 'fixture') {
    try {
      candidates = await ctx.chronicleSearchV2({
        role: auth.role,
        validAt,
        knownAt,
      });
      mode = 'SCOPED DEMO DATABASE';
    } catch {
      return abstain('Scoped database retrieval unavailable; no cross-mode fallback');
    }
  } else {
    if (input.mode === 'live')
      return abstain('Scoped database retrieval unavailable; no cross-mode fallback');
    candidates = fixtures;
    mode = 'BUNDLED FIXTURE';
  }
  if (!Array.isArray(candidates) || candidates.length > 1000)
    return abstain('Unusable retrieval result');
  // This is a closed fictional corpus, not arbitrary ingestion. Validate all
  // metadata before accepting any DB output, including a potentially relabelled
  // restricted fixture. No unknown/edited row can surface or reach embeddings.
  if (mode === 'SCOPED DEMO DATABASE' && !candidates.every(trustedFixture))
    return abstain('Scoped corpus integrity check failed');
  // The scoped database query already enforces this predicate; repeat it here
  // before any ranking, embedding, cache access, metrics or response.
  const docs = candidates.filter((d) => d && eligible(d, auth, validAt, knownAt));
  if (
    docs.some(
      (d) =>
        typeof d.id !== 'string' ||
        typeof d.text !== 'string' ||
        typeof d.topic !== 'string' ||
        typeof d.version !== 'string' ||
        typeof d.source !== 'string',
    ) ||
    new Set(docs.map((d) => d.id)).size !== docs.length
  )
    return abstain('Unusable authorized evidence');
  let embedding = { mode: 'BM25_ONLY', reason: 'EMBEDDINGS_UNCONFIGURED', vectors: null };
  if (input.mode === 'fixture') {
    embedding.reason = 'OFFLINE_FIXTURE_MODE';
  } else if (!syntheticQueries.includes(query) || !docs.every(trustedFixture)) {
    embedding.reason = 'NON_PRESET_QUERY_OR_UNVERIFIED_FIXTURE';
  } else if (docs.length && ctx.embedder) {
    try {
      const result = await ctx.embedder.embed([query, ...docs.map((d) => d.text)], {
        tenant: auth.tenant,
        role: auth.role,
      });
      if (result?.mode === 'BGE-M3' && denseVectorsOK(result.vectors, docs.length + 1)) {
        embedding = {
          mode: 'BGE-M3',
          vectors: result.vectors,
          reason: ['BINDING_RESPONSE_VALIDATED', 'ROLE_SCOPED_CACHE_HIT'].includes(
            result.reason,
          )
            ? result.reason
            : 'VALIDATED_DENSE_VECTORS',
        };
      } else {
        // Do not propagate provider error strings or cache internals into a response.
        embedding.reason = safeEmbeddingReasons.has(result?.reason)
          ? result.reason
          : 'PROVIDER_OR_BUDGET_UNAVAILABLE';
      }
    } catch {
      embedding.reason = 'PROVIDER_OR_BUDGET_UNAVAILABLE';
    }
  }
  const ranks = rank(query, docs, embedding.vectors),
    best = ranks[0];
  const scope = {
    mode,
    demoRole: auth.role,
    validAt,
    knownAt,
    retrieval: embedding.mode,
    embeddingStatus: embedding.reason,
  };
  const metrics = {
    eligibleEvidence: docs.length,
    rankedEvidence: ranks.length,
    coverage: best?.coverage ?? 0,
    rrf: best?.rrf ?? 0,
  };
  if (!best || best.coverage < 0.55 || best.bm25 <= 0)
    return abstain('Insufficient authorized evidence', scope, metrics);
  const d = docs.find((x) => x.id === best.id);
  // Conflicting contemporaneous approved evidence is not resolved by score order.
  if (docs.some((x) => x.topic === d.topic && x.id !== d.id && x.text !== d.text))
    return abstain('Multiple conflicting approved records for the same topic', scope, metrics);
  if (ranks[1] && best.rrf - ranks[1].rrf < 0.0003 && ranks[1].coverage >= 0.55)
    return abstain('Ambiguous evidence ranking', scope, metrics);
  return {
    decision: 'EVIDENCE',
    summary: d.text,
    metrics,
    details: {
      ...scope,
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
