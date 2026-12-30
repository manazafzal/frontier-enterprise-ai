import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDocument } from '../studies/decision-register-v3/edge/facts.mjs';
import { notice, supported } from '../studies/decision-register-v3/edge/notice.mjs';
test('date quote needs current version, positive context and UTF8 boundaries', async () => {
  const doc = await makeDocument({
    id: 'lease',
    version: 1,
    text: '🏡 Lease L1\nAmount 500 AUD\nNotice date 2026-12-01',
  });
  const fact = await notice(doc);
  assert.ok(await supported(doc, fact));
  assert.equal(
    Buffer.from(doc.text).subarray(fact.byte_start, fact.byte_end).toString(),
    fact.value,
  );
  assert.equal(await supported({ ...doc, version: 2 }, fact), false);
  assert.equal(await supported(doc, { ...fact, byte_start: 1 }), false);
  for (const text of [
    doc.text + ' unless disputed',
    doc.text.replace('date', 'date is not'),
    doc.text + '\n' + doc.text,
  ]) {
    assert.equal((await notice(await makeDocument({ ...doc, text }))).value, 'UNKNOWN');
  }
});
