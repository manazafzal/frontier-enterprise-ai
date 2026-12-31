import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger, verify } from '../apps/ledgertrace.mjs';

async function chain() {
  const ledger = new Ledger();
  await ledger.append({
    accountId: 'A',
    eventId: 'U',
    type: 'usage',
    quantity: 2,
    unitPriceCents: 50,
  });
  await ledger.append({
    accountId: 'A',
    eventId: 'C',
    type: 'adjustment',
    deltaCents: -10,
    referenceId: 'U',
  });
  return ledger.snapshot()[0];
}

test('strict receipt verifier accepts canonical typed chain', async () =>
  assert.equal(await verify(await chain()), true));
test('strict receipt verifier rejects string-encoded derived usage amount', async () => {
  const a = await chain();
  a.events[0].deltaCents = '100';
  assert.equal(await verify(a), false);
});
test('strict receipt verifier rejects string-encoded adjustment placeholder', async () => {
  const a = await chain();
  a.events[1].quantity = '0';
  assert.equal(await verify(a), false);
});
test('strict receipt verifier rejects noncanonical empty reference', async () => {
  const a = await chain();
  a.events[0].referenceId = [''];
  assert.equal(await verify(a), false);
});
test('strict receipt verifier rejects fields outside signed-format scope', async () => {
  const a = await chain();
  a.events[0].authorization = 'unspecified';
  assert.equal(await verify(a), false);
});
test('strict receipt verifier rejects unknown account-envelope fields', async () =>
  assert.equal(await verify({ ...(await chain()), approved: true }), false));
