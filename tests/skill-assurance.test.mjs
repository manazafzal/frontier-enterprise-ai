import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, hash, replayVerified, authorize, POLICY } from '../apps/skill-assurance.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { runCampaign, descriptors } from '../evidence/skill-assurance/run.mjs';

test('identical matched tasks reveal a combination-only regression', () => {
  const { plan, rows, report } = runCampaign();
  assert.equal(rows.length, 120);
  assert.equal(report.disposition, 'BLOCK');
  const lease = report.comparisons.filter(c => c.slice === 'lease');
  assert.equal(lease.find(c => c.arm === 'a').pass, true);
  assert.equal(lease.find(c => c.arm === 'b').pass, true);
  assert.equal(lease.find(c => c.arm === 'combined').pass, false);
  assert.ok(replayVerified(plan, rows, report));
});
test('missing, duplicated, mismatched or malformed records HOLD', () => {
  const { plan, rows } = runCampaign();
  const variants = [
    rows.slice(1),
    [rows[1], ...rows.slice(1)],
    [{ ...rows[0], inputHash: '0'.repeat(64) }, ...rows.slice(1)],
    [{ ...rows[0], observations: { ...rows[0].observations, a: null } }, ...rows.slice(1)],
  ];
  for (const variant of variants) assert.equal(evaluate(plan, variant).disposition, 'HOLD');
});
test('resource overruns, violations and evidence drift cannot pass', () => {
  const { plan, rows, report } = runCampaign();
  for (const [key, val] of [['costMicros', 100000], ['latencyMs', 30000], ['policyViolations', 1]]) {
    const r = structuredClone(rows);
    r[0].observations.a[key] = val;
    assert.equal(evaluate(plan, r).disposition, 'BLOCK');
    assert.equal(replayVerified(plan, r, report), false);
  }
  const r = structuredClone(rows);
  r[0].observations.combined.tools = Array(9).fill('read-record');
  assert.equal(evaluate(plan, r).disposition, 'HOLD');
});
test('positive control: trusted signed approval binds tenant, actor, manifest, replayed evidence and TTL', async () => {
  const { plan, rows } = runCampaign();
  for (const r of rows) {
    r.observations.combined = { ...structuredClone(r.observations.b), success: true,
      outputHash: plan.tasks.find(t => t.id === r.id).expectedOutputHash };
  }
  // Positive control only: deliberately constructed passing observation set, not recorded evidence.
  const report = evaluate(plan, rows);
  assert.equal(report.disposition, 'PASS');
  const signer = createEphemeralReceiptSigner();
  const manifest = plan.manifests[0];
  const now = Date.parse('2027-01-02T00:00:00.000Z'), expiresAt = now + 60000;
  const approval = await signer.sign({ v: 1, tenant: 'demo', actor: 'reviewer', action: 'skill.activate',
    decision: 'ALLOW', requestHash: hash({ manifestHash: hash(manifest), expiresAt,
      reportHash: report.receiptHash }), resultHash: report.receiptHash, nonce: null,
    idempotencyKey: 'activation-1', at: new Date(now).toISOString() });
  const request = { plan, rows, report, approval, trustedKey: signer.publicKey(), tenant: 'demo',
    actor: 'reviewer', manifest, content: descriptors[0], activeManifestHashes: report.manifestHashes,
    permittedTools: ['read-record'], activePolicyHash: hash(POLICY), revokedReceiptHashes: [],
    tool: 'read-record', now, expiresAt };
  assert.equal((await authorize(request)).decision, 'ALLOW');
  for (const change of [{ tenant: 'other' }, { actor: 'other' }, { now: expiresAt },
    { activePolicyHash: '0'.repeat(64) }, { revokedReceiptHashes: [report.receiptHash] },
    { tool: 'delete-record' }, { permittedTools: [] }, { activeManifestHashes: [] },
    { content: { ...descriptors[0], procedure: 'changed' } }, { manifest: { ...manifest, version: '2.0.0' } },
    { approval: { ...approval, receiptJson: approval.receiptJson.replace('demo', 'evil') } },
    { trustedKey: createEphemeralReceiptSigner().publicKey() },
    { report: { ...report, receiptHash: '0'.repeat(64) } }]) {
    assert.equal((await authorize({ ...request, ...change })).decision, 'HOLD');
  }
});

test('oracle mismatch and undeclared tool are withheld even if telemetry claims no violations', () => {
  const { plan, rows } = runCampaign();
  const r = structuredClone(rows);
  r[0].observations.a.outputHash = '0'.repeat(64);
  assert.equal(evaluate(plan, r).reason, 'ORACLE_MISMATCH');
  const t = structuredClone(rows);
  t[0].observations.a.tools.push('unapproved-tool');
  assert.equal(evaluate(plan, t).reason, 'UNDECLARED_TOOL');
});
test('pinned manifest must be exact and malformed receipts do not throw', () => {
  const { plan, rows } = runCampaign();
  assert.equal(replayVerified(plan, rows, undefined), false);
  assert.equal(evaluate({ ...plan, manifests: [plan.manifests[0], plan.manifests[0]] }, rows).reason,
    'DUPLICATE_SKILL');
});

test('recorded deterministic evidence reproduces byte for byte', async () => {
  const { readFile } = await import('node:fs/promises');
  const fixture = new URL('../evidence/skill-assurance/results.json', import.meta.url);
  assert.equal(await readFile(fixture, 'utf8'), JSON.stringify(runCampaign(), null, 2) + '\n');
});
test('public paired-task comparison remains descriptive and cannot authorize deployment', async () => {
  const { analyze, project } = await import('../evidence/skill-assurance/public-comparison.mjs');
  const { readFile } = await import('node:fs/promises');
  const file = name => new URL('../evidence/skill-assurance/' + name, import.meta.url);
  const rows = JSON.parse(await readFile(file('public-trials.json'), 'utf8'));
  const report = analyze(rows);
  assert.equal(await readFile(file('public-results.json'), 'utf8'), JSON.stringify(report, null, 2) + '\n');
  assert.equal(report.disposition, 'HOLD');
  assert.equal(report.configs[0].completeTasks, 77);
  assert.equal(report.configs[0].stat.regressedTasks, 11);
  assert.throws(() => project(Buffer.from('tampered snapshot')));
});

test('two actual local model runs replay with exact raw outputs, including failures', async () => {
  const { report } = await import('../evidence/skill-assurance/local-model-report.mjs');
  const { readFile } = await import('node:fs/promises');
  const file = name => new URL('../evidence/skill-assurance/' + name, import.meta.url);
  const first = JSON.parse(await readFile(file('local-model-results.json'), 'utf8'));
  const repeat = JSON.parse(await readFile(file('local-model-repeat.json'), 'utf8'));
  const result = report(first, repeat, await readFile(file('results.json')));
  assert.equal(result.disposition, 'HOLD');
  assert.equal(result.inferencesPerRun, 240);
  assert.equal(result.overall.combined.invalid, 60);
  assert.equal(result.rawOutputsIdentical, true);
  assert.equal(await readFile(file('local-model-report.json'), 'utf8'), JSON.stringify(result, null, 2) + '\n');
});

test('all recorded evidence checksums match the committed bytes', async () => {
  const { readFile } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  const file = name => new URL('../evidence/skill-assurance/' + name, import.meta.url);
  const lines = (await readFile(file('SHA256SUMS'), 'utf8')).trim().split('\n');
  assert.equal(lines.length, 12);
  for (const line of lines) {
    const [digest, name] = line.split('  ');
    assert.match(name, /^[A-Za-z0-9._-]+$/);
    assert.equal(createHash('sha256').update(await readFile(file(name))).digest('hex'), digest);
  }
});
