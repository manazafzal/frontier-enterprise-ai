import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../studies/offline-v1/mock.mjs';
test('mock comparator only, no transport or paid fallback', () => {
  const ids = ['one', 'two'],
    cleared = new Set(ids),
    opts = { enabled: true, limit: 4, tokens: 256, deadline: 1000 };
  const ok = { ms: 10, http: 200, finish: 'STOP', text: 'B' };
  const data = { one: [{ http: 429, ms: 10 }, ok], two: [{ ...ok, text: 'B.' }] };
  assert.equal(compare(ids, cleared, data).calls, 0);
  assert.throws(() => compare(ids, new Set(), data, opts));
  assert.equal(compare(ids, cleared, data, { ...opts, limit: 1 }).state, 'BUDGET_STOP');
  assert.equal(compare(ids, cleared, {}, opts).state, 'INTERRUPTED');
  assert.equal(compare(ids, cleared, data, { ...opts, deadline: 1 }).state, 'TIMEOUT');
  assert.deepEqual(
    compare(ids, cleared, data, opts).out.map((x) => x.status),
    ['OK', 'INVALID'],
  );
});
