import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmark } from '../studies/offline-v1/gemini.mjs';

const fake = { key: 'synthetic-test', enabled: true, confirmed: true, wait: async () => {} };
function answer(text) {
  return Response.json({
    modelVersion: 'gemini-3.5-flash-lite',
    usageMetadata: { totalTokenCount: 120 },
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
  });
}
test('Gemini operator requires live opt-in, tier confirmation and a key', async () => {
  for (const override of [
    { enabled: false },
    { confirmed: false },
    { key: '' },
    { limit: 5 },
  ]) {
    const r = await benchmark({ ...fake, ...override, send: assert.fail });
    assert.equal(r.requests, 0);
  }
});
test('fixed fictional pair, structured output, bounded retries and redaction', async () => {
  let count = 0;
  const r = await benchmark({
    ...fake,
    send: async (url, o) => {
      assert.equal(
        url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      );
      assert.equal(o.redirect, 'error');
      const body = JSON.parse(o.body);
      assert.deepEqual(body.generationConfig.responseSchema.enum, ['A', 'B']);
      assert.match(body.contents[0].parts[0].text, /kite festival|purple card/);
      count++;
      return count === 1 ? new Response('', { status: 503 }) : answer(count === 2 ? 'A' : 'B');
    },
  });
  assert.equal(r.status, 'COMPLETE');
  assert.equal(r.requests, 3);
  assert.deepEqual(
    r.results.map((x) => x.label),
    ['A', 'B'],
  );
  assert.ok(!JSON.stringify(r).includes(fake.key));
});
test('partial results cannot shrink the denominator', async () => {
  let n = 0;
  const r = await benchmark({
    ...fake,
    send: async () => {
      if (n++) throw Error('transport');
      return answer('A');
    },
  });
  assert.equal(r.status, 'INTERRUPTED');
  assert.equal(r.results.length, 1);
  assert.equal(r.intended, 2);
});
test('quota, retry, malformed output, refusal and timing bounds', async () => {
  for (const [status, send, calls] of [
    ['QUOTA_STOP', () => new Response('per day', { status: 429 }), 1],
    ['RETRY_LIMIT', () => new Response('busy', { status: 503 }), 3],
    [
      'BUDGET_STOP',
      () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
      1,
    ],
    ['INVALID_FORMAT', () => answer('A or B'), 1],
    ['REFUSED', () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }), 1],
    [
      'TIMEOUT',
      () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
      1,
    ],
  ]) {
    const r = await benchmark({ ...fake, send });
    assert.equal(r.status, status);
    assert.equal(r.requests, calls);
  }
});
