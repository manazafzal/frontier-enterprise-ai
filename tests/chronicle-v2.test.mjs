import test from 'node:test';
import assert from 'node:assert/strict';
import { run, fixtures, digest, defaultQuery, rank } from '../apps/chronicle-v2.mjs';
const travel = {
  demoRole: 'compliance',
  query: 'overnight hotel accommodation reimbursement cap',
};
const lease = {
  demoRole: 'leasing',
  query: 'commercial lease evidence checklist signed lease amendment',
};
const aml = {
  demoRole: 'compliance',
  query: 'fictional AML onboarding file compliance reviewer verification',
};
test('public default is the public desk; offline BM25', async () => {
  const r = await run();
  assert.equal(r.decision, 'EVIDENCE');
  assert.match(r.summary, /public contact desk/);
  assert.equal(r.details.demoRole, 'public');
  assert.equal(r.details.retrieval, 'BM25_ONLY');
  assert.equal(r.metrics.eligibleEvidence, 2);
  assert.equal(r.details.citation.sha256, digest(r.summary));
});
test('current corrected policy with explicit compliance role', async () => {
  const r = await run(travel);
  assert.equal(r.decision, 'EVIDENCE');
  assert.match(r.summary, /240/);
});
test('prior known-time view', async () =>
  assert.match((await run({ ...travel, knownAt: '2026-03-01' })).summary, /250/));
test('prior effective date with later knowledge', async () =>
  assert.match((await run({ ...travel, validAt: '2025-12-31' })).summary, /220/));
test('half-open knowledge boundary', async () =>
  assert.match((await run({ ...travel, knownAt: '2026-05-01' })).summary, /240/));
test('cross tenant, group, identity and vector claims rejected', async () => {
  for (const fields of [
    { tenant: 'other' },
    { groups: ['compliance'] },
    { auth: {} },
    { vector: [1] },
  ]) {
    const r = await run({ ...travel, ...fields });
    assert.equal(r.decision, 'ABSTAIN');
    assert.deepEqual(r.metrics, {});
  }
});
test('unknown prototype role and role mismatch fail closed', async () => {
  for (const demoRole of ['finance', '__proto__', 'constructor', 'COMPLIANCE', null, []])
    assert.equal((await run({ demoRole })).decision, 'ABSTAIN');
  assert.equal((await run(travel, { demoRole: 'public' })).decision, 'ABSTAIN');
});
test('unrelated query abstains', async () =>
  assert.equal((await run({ query: 'aircraft gearbox oxygen' })).decision, 'ABSTAIN'));
test('compliance→public hides all restricted rows, counts, and ranking', async () => {
  assert.match((await run(travel)).summary, /240/);
  const p = await run({ ...travel, demoRole: 'public' });
  assert.equal(p.decision, 'ABSTAIN');
  assert.equal(p.metrics.eligibleEvidence, 2);
  assert.ok(!/travel-|reimbursement|\$240|finance|privacy officer/.test(JSON.stringify(p)));
});
test('leasing sees own checklist; compliance-only AML doc invisible', async () => {
  assert.match((await run(lease)).summary, /signed lease/);
  assert.match((await run(aml)).summary, /unresolved discrepancies/);
  const p = await run({ ...aml, demoRole: 'leasing' });
  assert.equal(p.decision, 'ABSTAIN');
  assert.equal(p.metrics.eligibleEvidence, 3);
  assert.ok(!JSON.stringify(p).includes('aml-file-review'));
});
test('date invalid', async () =>
  assert.equal((await run({ validAt: '2026-02-30' })).decision, 'ABSTAIN'));
test('database mode demands scoped adapter and refuses fallback', async () => {
  assert.equal((await run({ ...travel, mode: 'live' })).decision, 'ABSTAIN');
  assert.equal(
    (
      await run(travel, {
        chronicleSearchV2: async () => {
          throw Error();
        },
      })
    ).decision,
    'ABSTAIN',
  );
});
test('legacy auth and search adapter cannot authorize anything', async () => {
  const p = await run(
    { query: travel.query },
    {
      auth: { tenant: 'demo', groups: ['compliance'] },
      chronicleSearch: async () => fixtures,
    },
  );
  assert.equal(p.decision, 'ABSTAIN');
});
test('database query takes server role/date only and postfilters overbroad response', async () => {
  let observed;
  let r = await run(
    { ...travel, mode: 'live' },
    { chronicleSearchV2: async (x) => ((observed = x), fixtures) },
  );
  assert.deepEqual(observed, {
    role: 'compliance',
    validAt: '2026-12-28',
    knownAt: '2026-12-28',
  });
  assert.match(r.summary, /240/);
  assert.ok(!/999|800/.test(JSON.stringify(r)));
});
test('conflicting known approved records abstain', async () => {
  const r = await run({ demoRole: 'compliance', query: 'supplier review interval' });
  assert.equal(r.decision, 'ABSTAIN');
  assert.match(r.summary, /conflicting/);
});
test('DB relabelled restricted fixture or unknown row fails closed before embeddings', async () => {
  const restricted = fixtures.find((d) => d.id === 'travel-2026-corrected');
  const embedder = {
    embed: async () => {
      throw Error('should not be called');
    },
  };
  for (const d of [
    { ...restricted, groups: ['public'] },
    { ...restricted, id: 'unknown' },
  ]) {
    const r = await run({}, { chronicleSearchV2: async () => [d], embedder });
    assert.equal(r.decision, 'ABSTAIN');
    assert.match(r.summary, /integrity/);
    assert.deepEqual(r.metrics, {});
    assert.ok(!JSON.stringify(r).includes('240'));
  }
});
test('overflow refuses truncated corpus', async () => {
  assert.equal(
    (await run(travel, { chronicleSearchV2: async () => Array(1001).fill(fixtures[0]) }))
      .decision,
    'ABSTAIN',
  );
});
test('ACL before embedding/cache, only exact safe preset text, validated dense vector result', async () => {
  const vectors = (n) => Array.from({ length: n }, () => [1, ...Array(1023).fill(0)]);
  let calls = 0;
  const embedder = {
    embed: async (texts, context) => {
      calls++;
      assert.equal(context.role, 'public');
      assert.deepEqual(texts, [defaultQuery, fixtures[0].text, fixtures[1].text]);
      return { mode: 'BGE-M3', vectors: vectors(texts.length) };
    },
  };
  const result = await run({}, { chronicleSearchV2: async () => fixtures, embedder });
  assert.equal(result.details.retrieval, 'BGE-M3');
  assert.equal(calls, 1);
  const offline = await run({ query: 'private arbitrary pasted information' }, { embedder });
  assert.equal(offline.details.retrieval, 'BM25_ONLY');
  assert.equal(calls, 1);
});
test('bad provider shape falls back BM25 with no invented cosine', async () => {
  const p = await run(
    {},
    { embedder: { embed: async () => ({ mode: 'BGE-M3', vectors: [[1], [1]] }) } },
  );
  assert.equal(p.details.retrieval, 'BM25_ONLY');
  assert.ok(p.details.ranking.every((x) => x.cosine === null));
  assert.deepEqual(
    rank(defaultQuery, fixtures.slice(0, 1)),
    rank(defaultQuery, fixtures.slice(0, 1)),
  );
});

test('OAIC commencement: current public guidance, pre-commencement and pre-known abstention', async () => {
  const query = 'OAIC guidance privacy policy personal information significant decisions';
  const current = await run({ query });
  assert.equal(current.decision, 'EVIDENCE');
  assert.equal(current.details.citation.id, 'oaic-app-1-adm');
  assert.match(current.details.citation.source, /oaic.gov.au/);
  assert.equal((await run({ query, validAt: '2026-12-09' })).decision, 'ABSTAIN');
  assert.equal((await run({ query, knownAt: '2026-12-09' })).decision, 'ABSTAIN');
});

test('explicit fixture mode does not invoke configured provider', async () => {
  const result = await run(
    { mode: 'fixture' },
    {
      embedder: {
        embed: async () => {
          throw Error('not called');
        },
      },
    },
  );
  assert.equal(result.details.retrieval, 'BM25_ONLY');
  assert.equal(result.details.embeddingStatus, 'OFFLINE_FIXTURE_MODE');
});

test('only safe embedding status enums surface in the output', async () => {
  for (const reason of [
    'AI_BINDING_DISABLED',
    'BUDGET_EXHAUSTED_OR_UNAVAILABLE',
    'private provider error',
  ]) {
    const result = await run(
      {},
      { embedder: { embed: async () => ({ mode: 'BM25_ONLY', reason }) } },
    );
    assert.equal(
      result.details.embeddingStatus,
      reason.startsWith('private') ? 'PROVIDER_OR_BUDGET_UNAVAILABLE' : reason,
    );
  }
});
