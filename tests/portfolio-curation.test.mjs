import test from 'node:test';
import assert from 'node:assert/strict';
import { products, core, internalProducts } from '../web/catalog.mjs';
import { apps } from '../supporting-browser/layer-c.mjs';
import { handle } from '../worker.mjs';

test('catalog advertises only the five selected supporting entries in this repository', () => {
  assert.deepEqual([...products, ...core].map((entry) => entry[0]).sort(), [
    'causalguard',
    'filingverifier',
    'gridshift-live',
    'labelforge',
    'ledgertrace',
  ]);
  assert.deepEqual(
    apps.map((entry) => entry.id),
    ['labelforge'],
  );
  assert.deepEqual(internalProducts.map((entry) => entry[0]).sort(), [
    'chronicle-v2',
    'evaldiff',
    'mcp-firewall',
  ]);
});

test('backend retains required predecessor engines but excludes retired standalone apps', async () => {
  const endpoint = 'http://localhost/api/frontier/v1/';
  const health = await handle(new Request(endpoint + 'health'));
  assert.equal(health.status, 200);
  const { apps: engineIds } = await health.json();
  assert.deepEqual(engineIds.sort(), [
    'causalguard',
    'chronicle-v2',
    'evaldiff',
    'filingverifier',
    'gridshift-live',
    'ledgertrace',
    'mcp-firewall',
  ]);
  for (const id of ['patchproof', 'adversesignal']) {
    const retired = await handle(new Request(endpoint + 'run/' + id, { method: 'POST' }));
    assert.equal(retired.status, 404);
  }
});
