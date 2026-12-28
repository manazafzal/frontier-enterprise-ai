import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { historicalGate } from '../apps/gridshift-live.mjs';
import { apps } from '../supporting-browser/layer-d.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const objectHash = (value) => sha256(JSON.stringify(value));

test('extracted fixture JSON bytes exactly match the pre-refactor payload plus newline', async () => {
  const fixtures = [
    [
      '../fixtures/gridshift-benchmark.json',
      'c234c7c6e10a9b0d18a687fd01d44ee0e8f97f95108331a99f501036f7804cea',
    ],
    [
      '../supporting-browser/fixtures/layer-d.json',
      '1758addc7d6bab1a08196071dc9c339162d656e810e5594a3bfa3a0878c13f70',
    ],
  ];
  for (const [path, hash] of fixtures) {
    const raw = await readFile(new URL(path, import.meta.url));
    assert.equal(sha256(raw), hash);
    assert.doesNotThrow(() => JSON.parse(raw.toString('utf8')));
  }
});

test('GridShift historical gate default result is unchanged from phase 0', () => {
  assert.equal(
    objectHash(historicalGate()),
    '8857a5f5a21c5e0cd540e5694bf945afecfa08821cb26095cf1b43902c7a8d3c',
  );
});

test('all five layer-D application baseline default results are unchanged', async () => {
  const expected = {
    metertrace: '9953be12d4a09d1ed78896f898fa7e68c8dbc788e6285a3a423d94e1b6736c4b',
    inferenceops: '005ca20921357d97c6ce2791794b140b1a591de568736ea88e47a56a2b1e78d1',
    fluxroute: '178eae10b120658683281fc7a5ec3f2c5029eefc44113a3ca75002048e515572',
    gridshift: '0d2fc9671a08da0af3ba2cabe0f92a1ca2fb29f043dbf64bb66c56d665b62582',
    finopsbrain: '09ca23c216ac7309bbec7ce5dff907ea4765cf68a443cd8e2566b4ce507ba462',
  };
  assert.deepEqual(Object.keys(expected).sort(), apps.map(({ id }) => id).sort());
  for (const app of apps) {
    const input = Object.fromEntries(
      app.controls.map(({ name, default: value }) => [name, value]),
    );
    assert.equal(objectHash(await app.run(input)), expected[app.id], app.id);
  }
});
