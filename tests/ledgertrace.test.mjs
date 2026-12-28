import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, verify, run } from '../apps/ledgertrace.mjs';
const usage = {
  accountId: 'A',
  eventId: 'E1',
  type: 'usage',
  quantity: 3,
  unitPriceCents: 11,
};
const add = {
  accountId: 'A',
  eventId: 'ADJ',
  type: 'adjustment',
  referenceId: 'E1',
  deltaCents: -10,
};
test('fixture exactly one invoice matches, one mismatch of 1 cent', async () => {
  const r = await run();
  assert.equal(r.decision, 'REVIEW');
  assert.deepEqual(r.metrics, {
    accepted: 4,
    duplicates: 31,
    rejected: 0,
    accounts: 2,
    matchedInvoices: 1,
    reconciliationExceptions: 1,
    hashChainVerified: true,
  });
  assert.equal(r.details.reconciliation[1].discrepancyCents, 1);
});
test('32 concurrent retries: one accepted, rest duplicate single charge', async () => {
  const l = new Ledger();
  const results = await Promise.all(Array.from({ length: 32 }, () => l.append(usage)));
  assert.equal(results.filter((r) => r.status === 'ACCEPTED').length, 1);
  assert.equal(results.filter((r) => r.status === 'DUPLICATE').length, 31);
  assert.equal(l.snapshot()[0].balanceCents, 33);
  assert.equal(new Set(results.map((r) => r.hash)).size, 1);
});
test('conflicting payload for same ID fails closed without mutation', async () => {
  const l = new Ledger();
  await l.append(usage);
  const before = l.snapshot();
  await assert.rejects(() => l.append({ ...usage, quantity: 4 }), /conflict/);
  assert.deepEqual(l.snapshot(), before);
});
test('same ID on two independent accounts does not collide', async () => {
  const l = new Ledger();
  await l.append(usage);
  await l.append({ ...usage, accountId: 'B' });
  assert.equal(l.snapshot().length, 2);
});
test('adjustment append exact, does not rewrite original', async () => {
  const l = new Ledger();
  const original = await l.append(usage);
  await l.append(add);
  assert.equal(l.snapshot()[0].balanceCents, 23);
  assert.equal(l.snapshot()[0].events[0].hash, original.hash);
  assert.equal(await verify(l.snapshot()[0]), true);
});
test('cannot adjust absent, other-account or adjustment references', async () => {
  const l = new Ledger();
  await assert.rejects(() => l.append(add), /reference/);
  await l.append({ ...usage, accountId: 'B' });
  await assert.rejects(() => l.append(add));
  await l.append(usage);
  await l.append(add);
  await assert.rejects(() => l.append({ ...add, eventId: 'ADJ2', referenceId: 'ADJ' }));
});
test('integer-only math and no overflow', async () => {
  const l = new Ledger();
  for (const e of [
    { ...usage, quantity: 1.5 },
    { ...usage, unitPriceCents: -1 },
    { ...usage, quantity: Number.MAX_SAFE_INTEGER, unitPriceCents: 2 },
    { ...usage, quantity: NaN },
    { ...usage, quantity: 0 },
    { ...usage, unitPriceCents: '11' },
    { ...usage, extra: 1 },
  ])
    await assert.rejects(() => l.append(e));
  assert.equal(l.snapshot().length, 0);
});
test('sum overflow rejected with unchanged head', async () => {
  const l = new Ledger();
  await l.append({ ...usage, quantity: 1, unitPriceCents: Number.MAX_SAFE_INTEGER });
  const before = l.snapshot();
  await assert.rejects(() => l.append({ ...usage, eventId: 'E2' }));
  assert.deepEqual(l.snapshot(), before);
});
test('tamper, reorder, deletion and balance mutation fail verification', async () => {
  const l = new Ledger();
  await l.append(usage);
  await l.append(add);
  const a = l.snapshot()[0];
  assert.equal(await verify(a), true);
  for (const b of [
    { ...a, events: a.events.slice(0, 1) },
    { ...a, events: [...a.events].reverse() },
    { ...a, balanceCents: 24 },
    { ...a, events: [{ ...a.events[0], quantity: 4 }, a.events[1]] },
  ])
    assert.equal(await verify(b), false);
});
test('receipt returned cannot mutate store', async () => {
  const l = new Ledger();
  const x = await l.append(usage);
  x.hash = '0';
  const snap = l.snapshot();
  snap[0].events[0].hash = '0';
  assert.equal(await verify(l.snapshot()[0]), true);
});
test('provided invoice reconciles exactly or reports missing', async () => {
  let r = await run({ events: [usage, add], invoices: [{ accountId: 'A', totalCents: 23 }] });
  assert.equal(r.decision, 'PASS');
  r = await run({ events: [usage] });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.details.reconciliation[0].status, 'MISSING INVOICE');
});
test('invoice on unknown account cannot silently match zero', async () => {
  const r = await run({ events: [usage], invoices: [{ accountId: 'B', totalCents: 0 }] });
  assert.equal(r.details.reconciliation[0].status, 'REVIEW');
});
test('malformed input and rejected event explicitly visible', async () => {
  assert.equal((await run({ events: [] })).decision, 'BLOCK');
  const r = await run({
    events: [usage, { ...usage, quantity: 4 }],
    invoices: [{ accountId: 'A', totalCents: 33 }],
  });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.rejected, 1);
});
test('duplicate invoice invalid', async () =>
  assert.equal(
    (
      await run({
        events: [usage],
        invoices: [
          { accountId: 'A', totalCents: 33 },
          { accountId: 'A', totalCents: 33 },
        ],
      })
    ).decision,
    'BLOCK',
  ));
