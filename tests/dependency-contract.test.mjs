import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = fileURLToPath(new URL('../scripts/verify-dependency-contract.mjs', import.meta.url));
function check(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  return { status: result.status, result: JSON.parse(result.stdout) };
}

test('dependency contract verifies both core and historical npm manifest scopes', () => {
  const status = check();
  assert.equal(status.status, 0);
  assert.equal(status.result.status, 'PASS');
  assert.equal(status.result.results[0].npm.length, 2);
  assert.ok(status.result.results[0].npm.some(row => row.use === 'HISTORICAL_OFFLINE_ONLY'));
  assert.equal(status.result.results[0].python.length, 2);
  assert.ok(status.result.results[0].python.every(row => row.transitiveLock === 'NOT_ESTABLISHED'));
});

test('missing expected dependency files cannot silently pass', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'frontier-dependency-check-'));
  try {
    const status = check('frontier-enterprise-ai=' + temporary);
    assert.equal(status.status, 1);
    assert.equal(status.result.status, 'FAIL');
    assert.equal(status.result.errors.length, 4);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});

test('unknown scope cannot silently pass', () => {
  const status = check('not-a-repository=.');
  assert.equal(status.status, 1);
  assert.match(status.result.errors[0].reason, /Unknown repository/);
});
