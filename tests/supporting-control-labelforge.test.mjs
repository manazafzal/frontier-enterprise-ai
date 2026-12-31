import test from 'node:test';
import assert from 'node:assert/strict';
import { labelforge, verifyLabelJournal } from '../supporting-browser/layer-c.mjs';

async function receipt(noise = 0.8) {
  return (await labelforge({ count: 30, noise })).details;
}
const replay = (r) => verifyLabelJournal(r.journal, r.count, r.head);
test('unanimous annotators use exactly two records per item; replay verifies', async () => {
  const r = await receipt(0);
  assert.equal(r.journal.length, 60);
  assert.equal(r.journalVerified, true);
  assert.equal((await replay(r)).resolved.length, 30);
});
test('disputed items include exact one adjudication; bounded 0.8 noise is quarantined', async () => {
  const r = await receipt();
  assert.equal(r.quarantine, true);
  assert.ok(r.disputes > 0);
  assert.equal(r.journal.length, 60 + r.disputes);
  assert.equal((await replay(r)).ok, true);
});
test('changed reviewer label fails unsigned chain replay against original head', async () => {
  const r = await receipt();
  r.journal[0].label = r.journal[0].label === 'billing' ? 'access' : 'billing';
  assert.equal((await replay(r)).ok, false);
});
test('deleted adjudication is not treated as independently resolved item', async () => {
  const r = await receipt();
  r.journal.splice(
    r.journal.findIndex((e) => e.actor === 'sim-adjudicator'),
    1,
  );
  assert.equal((await replay(r)).ok, false);
});
test('reordered/duplicate reviewer journal records refused', async () => {
  const r = await receipt();
  [r.journal[0], r.journal[1]] = [r.journal[1], r.journal[0]];
  assert.equal((await replay(r)).ok, false);
});
test('mismatched head or declared count refuses receipt', async () => {
  const r = await receipt();
  assert.equal((await verifyLabelJournal(r.journal, r.count, '0'.repeat(64))).ok, false);
  assert.equal((await verifyLabelJournal(r.journal, r.count + 1, r.head)).ok, false);
});
