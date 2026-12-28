import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorize, issueApproval, fixtureIdentity, run } from '../apps/mcp-firewall.mjs';
const report = {
  tool: 'send_report',
  params: { destination: 'internal-audit@example.com', reportId: 'R-001' },
};
const url = {
  tool: 'catalog_lookup',
  params: { url: 'https://catalog.example.com/v1/public/items' },
};
const sql = {
  tool: 'read_catalog',
  params: {
    query: 'SELECT id, name FROM public_catalog WHERE id = $1',
    parameters: ['SKU-1'],
  },
};
function context() {
  const consumed = new Set();
  return {
    identity: { ...fixtureIdentity, taints: [] },
    approvalKey: '0123456789abcdef0123456789abcdef',
    now: 1000,
    consumeNonce: async ({ tenant, nonce }) => {
      const k = tenant + ':' + nonce;
      if (consumed.has(k)) return false;
      consumed.add(k);
      return true;
    },
  };
}
const sign = (ctx, r = report, options = {}) =>
  issueApproval(r, ctx.identity, ctx.approvalKey, { now: ctx.now, ...options });
test('all fixture scenarios matched, expected explicit review', async () => {
  const r = await run();
  assert.equal(r.decision, 'PASS');
  assert.equal(r.metrics.matched, 9);
  assert.equal(r.metrics.review, 1);
});
test('caller cannot grant own trust', async () =>
  assert.equal((await run({ request: url, identity: fixtureIdentity })).decision, 'DENY'));
test('unknown tool and prototype properties rejected', async () => {
  for (const tool of ['constructor', '__proto__', 'other'])
    assert.equal((await authorize({ tool, params: {} }, context())).decision, 'DENY');
});
test('tool must be allowed for this identity', async () => {
  const c = context();
  c.identity.allowedTools = [];
  assert.equal((await authorize(url, c)).decision, 'DENY');
});
test('strict URL allowlist blocks deceptive origins and private address', async () => {
  const c = context();
  for (const u of [
    'https://catalog.example.com.evil.test/v1/public/items',
    'https://catalog.example.com@evil.test/v1/public/items',
    'http://127.0.0.1',
    'https://catalog.example.com/v1/public/items?secret=x',
    'https://catalog.example.com/v1/public/items#x',
  ])
    assert.equal(
      (await authorize({ tool: 'catalog_lookup', params: { url: u } }, c)).decision,
      'DENY',
    );
});
test('SQL exact parameterized template; injection and stacked statements denied', async () => {
  const c = context();
  assert.equal((await authorize(sql, c)).decision, 'ALLOW');
  for (const p of [
    { ...sql.params, query: sql.params.query + '; DROP TABLE public_catalog' },
    { ...sql.params, parameters: ["SKU-1' OR 1=1"] },
    { ...sql.params, parameters: ['SKU-1', 'SKU-2'] },
  ])
    assert.equal((await authorize({ ...sql, params: p }, c)).decision, 'DENY');
});
test('reject additional unexpected parameters', async () =>
  assert.equal(
    (await authorize({ ...url, params: { ...url.params, body: 'x' } }, context())).decision,
    'DENY',
  ));
test('approval required', async () =>
  assert.equal((await authorize(report, context())).decision, 'REVIEW'));
test('tainted RAG cannot take sensitive action even with valid approval', async () => {
  const c = context();
  const t = await sign(c);
  c.identity.taints = ['UNTRUSTED_RAG'];
  assert.equal((await authorize(report, c, t)).decision, 'DENY');
});
test('sensitive data cannot take public sink', async () => {
  const c = context();
  c.identity.taints = ['SENSITIVE_DATA'];
  assert.equal((await authorize(url, c)).decision, 'DENY');
});
test('exact request binding, actor and tenant', async () => {
  const c = context(),
    t = await sign(c);
  assert.equal(
    (await authorize({ ...report, params: { ...report.params, reportId: 'R-002' } }, c, t))
      .decision,
    'DENY',
  );
  for (const identity of [
    { ...c.identity, actor: 'other' },
    { ...c.identity, tenant: 'other' },
  ])
    assert.equal((await authorize(report, { ...c, identity }, t)).decision, 'DENY');
  assert.equal((await authorize(report, c, t)).decision, 'ALLOW');
});
test('tampered signature and expired/future approvals fail closed', async () => {
  const c = context(),
    t = await sign(c);
  assert.equal((await authorize(report, c, t.slice(0, -5) + 'aaaaa')).decision, 'DENY');
  assert.equal((await authorize(report, { ...c, now: 1060 }, t)).decision, 'DENY');
  assert.equal((await authorize(report, { ...c, now: 999 }, t)).decision, 'DENY');
});
test('no durable nonce function or DB unavailable denies', async () => {
  const c = context(),
    t = await sign(c);
  assert.equal(
    (await authorize(report, { ...c, consumeNonce: undefined }, t)).decision,
    'DENY',
  );
  assert.equal(
    (
      await authorize(
        report,
        {
          ...c,
          consumeNonce: async () => {
            throw Error('db unavailable');
          },
        },
        t,
      )
    ).decision,
    'DENY',
  );
});
test('32 parallel same approval has one ALLOW only', async () => {
  const c = context(),
    t = await sign(c);
  const result = await Promise.all(Array.from({ length: 32 }, () => authorize(report, c, t)));
  assert.equal(result.filter((x) => x.decision === 'ALLOW').length, 1);
  assert.equal(result.filter((x) => x.decision === 'DENY').length, 31);
});
test('distinct valid approvals not conflated', async () => {
  const c = context();
  assert.equal((await authorize(report, c, await sign(c))).decision, 'ALLOW');
  assert.equal((await authorize(report, c, await sign(c))).decision, 'ALLOW');
});
test('key unavailable rejects', async () => {
  const c = context(),
    t = await sign(c);
  assert.equal((await authorize(report, { ...c, approvalKey: '' }, t)).decision, 'DENY');
});
test('trusted source tags accumulate; public context cannot clear them', async () => {
  const { propagateTaint } = await import('../apps/mcp-firewall.mjs');
  const a = propagateTaint(fixtureIdentity, 'RAG'),
    b = propagateTaint(a, 'PUBLIC'),
    c = propagateTaint(b, 'PRIVATE');
  assert.deepEqual(c.taints, ['UNTRUSTED_RAG', 'SENSITIVE_DATA']);
  assert.throws(() => propagateTaint(c, 'unknown'));
});
