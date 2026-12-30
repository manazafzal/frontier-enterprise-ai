import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const fixture = JSON.parse(await readFile(new URL(
  '../web/agent-gateway/verify/historical-receipt.json', import.meta.url), 'utf8'));
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
async function eventually(predicate, label) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await tick();
  }
  assert.fail(label);
}
function harness() {
  const ids = ['key-source','receipt','verification','decoded','verify','tamper',
    'historical','key-status','key-id','key-material'];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    value: '', disabled: false, textContent: '', dataset: {},
    listeners: {}, addEventListener(name, f) { this.listeners[name] = f; },
    fire(name) { return this.listeners[name](); },
  }]));
  elements['key-source'].value = 'historical';
  globalThis.document = { getElementById: (id) => elements[id] };
  let fulfillHistorical;
  const historicalWait = new Promise(resolve => { fulfillHistorical = resolve; });
  let liveMode = 'offline';
  let pendingLive;
  globalThis.fetch = async (url) => {
    if (url === './historical-receipt.json') return historicalWait;
    if (liveMode === 'pending') return new Promise(resolve => {pendingLive=resolve;});
    if (liveMode === 'offline') throw new Error('Connection lost');
    return {ok:true,json:async()=>fixture.publicMaterial};
  };
  return {
    elements, release: () => fulfillHistorical({
      ok: true, json: async () => fixture,
    }),
    setLiveMode: mode => {liveMode = mode;},
    releaseLive: () => pendingLive({ok:true,json:async()=>fixture.publicMaterial}),
  };
}
test('a human-style paste made while the historical key loads is not silently overwritten', async () => {
  const {elements:e,release} = harness();
  await import('../web/agent-gateway/verify/verify.mjs?walkthrough=first');
  e.receipt.value = 'my pending receipt';
  e.receipt.fire('input');
  release();
  await eventually(() => !e.verify.disabled, 'key unavailable');
  assert.equal(e.receipt.value, 'my pending receipt');
});
test('recorded separate-trust verification, edit, malformed input, outage and restoration', async () => {
  const h = harness(), e = h.elements;
  await import('../web/agent-gateway/verify/verify.mjs?walkthrough=second');
  h.release();
  await eventually(() => !e.verify.disabled, 'key unavailable');
  await e.verify.fire('click');
  await eventually(() => e.verification.textContent.startsWith('VERIFIED'), 'valid example');
  assert.equal(e.decoded.hidden,false);
  e.receipt.value = '{not valid';e.receipt.fire('input');
  assert.equal(e.decoded.hidden,true);
  assert.match(e.verification.textContent,/Verify again/);
  await e.verify.fire('click');
  assert.match(e.verification.textContent,/NOT VERIFIED/);
  e['key-source'].value='live';await e['key-source'].fire('change');
  assert.equal(e.verify.disabled,true);
  assert.match(e.verification.textContent,/No other key was substituted/);
  await e.historical.fire('click');
  await eventually(() => !e.verify.disabled, 'pinned key not restored');
  await e.verify.fire('click');
  await eventually(() => e.verification.textContent.startsWith('VERIFIED'), 'restored example');
});
test('switching key source while request is pending cannot overwrite the current trust choice', async () => {
  const h = harness(), e = h.elements;
  await import('../web/agent-gateway/verify/verify.mjs?walkthrough=third');
  h.release();
  await eventually(() => !e.verify.disabled, 'key unavailable');
  h.setLiveMode('pending');
  e['key-source'].value='live';e['key-source'].fire('change');
  assert.equal(e.verify.disabled,true);
  e.historical.fire('click');
  await eventually(() => !e.verify.disabled, 'pinned key not restored');
  h.releaseLive();
  await tick();
  assert.match(e['key-status'].textContent,/Pinned recorded/);
});
