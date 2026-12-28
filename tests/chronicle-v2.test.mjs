import test from 'node:test';
import assert from 'node:assert/strict';
import { run, fixtures, embed, digest } from '../apps/chronicle-v2.mjs';
test('current corrected policy', async () => {
  let r = await run();
  assert.equal(r.decision, 'EVIDENCE');
  assert.match(r.summary, /240/);
  assert.equal(r.details.citation.sha256, digest(r.summary));
});
test('prior known-time view', async () => {
  let r = await run({ knownAt: '2026-03-01' });
  assert.match(r.summary, /250/);
});
test('prior effective date with later knowledge', async () => {
  let r = await run({ validAt: '2025-12-31' });
  assert.match(r.summary, /220/);
});
test('half-open knowledge boundary', async () => {
  assert.match((await run({ knownAt: '2026-05-01' })).summary, /240/);
});
test('cross tenant input cannot impersonate', async () =>
  assert.match((await run({ tenant: 'other', groups: ['legal'] })).summary, /240/));
test('explicit empty ACL denies', async () =>
  assert.equal((await run({}, { auth: { tenant: 'demo', groups: [] } })).decision, 'ABSTAIN'));
test('unrelated query abstains', async () =>
  assert.equal((await run({ query: 'aircraft gearbox oxygen' })).decision, 'ABSTAIN'));
test('wrong group abstains without secret text', async () => {
  let r = await run({ query: 'personal data breach notification' });
  assert.equal(r.decision, 'ABSTAIN');
  assert.ok(!JSON.stringify(r).includes('privacy officer'));
});
test('date invalid', async () =>
  assert.equal((await run({ validAt: '2026-02-30' })).decision, 'ABSTAIN'));
test('search adapter requires identity', async () =>
  assert.equal(
    (await run({}, { chronicleSearch: async () => fixtures })).decision,
    'ABSTAIN',
  ));
test('adapter failure not replaced by fixture', async () =>
  assert.equal(
    (
      await run(
        {},
        {
          auth: { tenant: 'demo', groups: ['finance'] },
          chronicleSearch: async () => {
            throw Error();
          },
        },
      )
    ).decision,
    'ABSTAIN',
  ));
test('post-filter database leak protection', async () => {
  let r = await run(
    {},
    { auth: { tenant: 'demo', groups: ['finance'] }, chronicleSearch: async () => fixtures },
  );
  assert.match(r.summary, /240/);
  assert.ok(!JSON.stringify(r).includes('999'));
});
test('conflicting approved records abstain', async () => {
  let c = {
    ...fixtures[2],
    id: 'conflict',
    text: 'Overnight hotel accommodation reimbursement cap is $400 per night.',
  };
  let r = await run(
    {},
    {
      auth: { tenant: 'demo', groups: ['finance'] },
      chronicleSearch: async () => [...fixtures, c],
    },
  );
  assert.equal(r.decision, 'ABSTAIN');
});
test('overflow refuses truncated corpus', async () =>
  assert.equal(
    (
      await run(
        {},
        {
          auth: { tenant: 'demo', groups: ['finance'] },
          chronicleSearch: async () => Array(1001).fill(fixtures[2]),
        },
      )
    ).decision,
    'ABSTAIN',
  ));
test('hash embedding deterministic normalized', () => {
  let v = embed('hotel reimbursement');
  assert.deepEqual(v, embed('hotel reimbursement'));
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-10);
});
