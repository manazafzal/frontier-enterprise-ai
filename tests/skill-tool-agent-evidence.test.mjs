import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const evidence = new URL('../evidence/skill-assurance/tool-agent/', import.meta.url);

test('bounded agent evidence has complete matched arms, oracle consistency, and release replay', () => {
  const report = JSON.parse(readFileSync(new URL('report.json', evidence), 'utf8'));
  assert.equal(report.executions, 1200);
  assert.equal(report.cohort, 120);
  assert.equal(report.infrastructureFailure.partialRows, 64);
  assert.equal(report.overall.length, 5);
  assert.equal(report.overall.find(x => x.arm === 'combined_guarded').unintendedDraft, 0);
  const output = execFileSync(process.execPath, [new URL('report.mjs', evidence).pathname], { encoding: 'utf8' });
  assert.match(output, /Verified 1200 workflow executions/);
});
