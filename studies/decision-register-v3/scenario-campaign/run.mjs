// No network, secrets, hosted database, personal information, or external effect.
// The only inputs are the sealed synthetic plan and frozen public quotation metadata.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, createWriteStream } from 'node:fs';
import assert from 'node:assert/strict';
import { generate, fields } from './cases.mjs';
import { makeDocument, makeManifest, reviewManifest } from '../edge/facts.mjs';
import { utf8Span } from '../utf8/utf8.mjs';
import { document, extract, disposition, verify } from '../lease-study/notice.mjs';
import { transition, appendEvent, verifyHistory } from '../../../register-server/policy.mjs';
const [mode, planPath, resultPath] = process.argv.slice(2);
const digest = (s) => createHash('sha256').update(s).digest('hex');
const encode = (x) => JSON.stringify(x);
if (mode === '--plan') {
  const plan = encode(generate()) + '\n';
  writeFileSync(planPath, plan, { flag: 'wx' });
  console.log('PLAN', JSON.parse(plan).length, digest(plan));
  process.exit(0);
}
if (mode !== '--run' || !planPath || !resultPath)
  throw Error('usage: --plan path | --run plan-path result-path');
const raw = readFileSync(planPath, 'utf8');
const cases = JSON.parse(raw);
assert.equal(raw, encode(generate()) + '\n', 'plan does not match frozen generator');
assert.equal(cases.length, 1476);
assert.equal(new Set(cases.map((x) => x.id)).size, cases.length);
const distinct = new Set(
  cases.map((x) => {
    const { facts, ...input } = x.input;
    return encode(input);
  }),
);
assert.equal(distinct.size, cases.length, 'no duplicate runtime input/control combinations');
const authors = {
  author: { id: 'fixture-author', workspace: 'qa-fixture', roles: ['author'] },
  reviewer: { id: 'fixture-reviewer', workspace: 'qa-fixture', roles: ['reviewer'] },
};
const scopeDefaults = {
  date: 'current',
  appEntity: 'yes',
  arranged: 'yes',
  personal: 'yes',
  significant: 'yes',
  role: 'sole',
};
const workflowDefaults = {
  'individual-lease': scopeDefaults,
  'vendor-lease': { ...scopeDefaults, role: 'substantial' },
  'company-lease': { ...scopeDefaults, personal: 'no', significant: 'no' },
  'aml-broker': { ...scopeDefaults, role: 'substantial' },
  'clerical-ai': { ...scopeDefaults, role: 'clerical' },
  'uncertain-llm': { ...scopeDefaults, appEntity: 'unknown', significant: 'unknown', role: 'unknown' },
};
function confirmation(bundle, mode) {
  if (mode === 'absent') return null;
  const c = {
    manifestSha256: bundle.manifestSha256,
    author: 'fixture-author',
    reviewer: 'fixture-reviewer',
    fields: [...fields],
    reviewKind: 'FICTIONAL_OPERATOR_REVIEW',
  };
  if (mode === 'self') c.reviewer = c.author;
  if (mode === 'partial') c.fields.pop();
  if (mode === 'duplicate') c.fields.push(fields[0]);
  if (mode === 'numeric') c.reviewer = 123;
  if (mode === 'stale-confirmation') c.manifestSha256 = '0'.repeat(64);
  return c;
}
async function runScope(c) {
  const i = c.input;
  const doc = await makeDocument({ id: c.id, version: 1, text: i.text });
  const bundle = await makeManifest(doc),
    manifest = JSON.parse(bundle.manifestText);
  const activeHash =
    i.review === 'stale-source'
      ? (await makeManifest(await makeDocument({ id: c.id, version: 2, text: i.text + '\nNew revision' })))
          .manifestSha256
      : bundle.manifestSha256;
  const reviewed = await reviewManifest(bundle, { activeHash, confirmation: confirmation(bundle, i.review) });
  const leaves = Object.fromEntries(reviewed.proof_trace.leaves.map((x) => [x.field, x.truth]));
  const props = Object.fromEntries(fields.map((f) => [f, manifest.facts[f].value]));
  const spans = Object.fromEntries(
    fields.map((f) => {
      const fct = manifest.facts[f],
        s = fct.text_span;
      const converted = s ? utf8Span(doc.text, s) : null;
      return [
        f,
        s
          ? {
              ...converted,
              quote: s.text,
              utf16_start: s.start,
              utf16_end: s.end,
              matches:
                Buffer.from(doc.text, 'utf8')
                  .subarray(converted.byte_start, converted.byte_end)
                  .toString('utf8') === s.text,
            }
          : null,
      ];
    }),
  );
  return {
    expectedView: { status: reviewed.status, truth: reviewed.proof_trace.truth, leaves },
    checks: {
      proposalsMatch: encode(props) === encode(i.facts),
      sourceDigest: doc.sha256 === digest(i.text),
      allSupportedSpansRoundtrip: Object.values(spans).every((x) => !x || x.matches),
      publicResearchOnly: reviewed.disclosureOnly === true && reviewed.human_override_rate === null,
    },
    receipt: {
      manifestSha256: bundle.manifestSha256,
      activeHash,
      proposed: props,
      spans,
      reason: reviewed.reason,
      confirmation: confirmation(bundle, i.review),
      tuple_sha256: manifest.tuple_sha256,
    },
  };
}
async function runNotice(c) {
  const i = c.input,
    d = await document({ id: c.id, version: i.version, text: i.text });
  const a =
    i.review === 'stale-source'
      ? await document({ id: c.id, version: i.version + 1, text: 'Source replaced.' })
      : d;
  const p = await extract(d, a);
  const review =
    i.review === 'absent'
      ? null
      : {
          kind: 'FICTIONAL_REVIEW',
          author: i.review === 'numeric' ? 123 : 'fixture-author',
          reviewer: i.review === 'self' ? 'fixture-author' : 'fixture-reviewer',
          sourceDigest: d.sha256,
          sourceVersion: d.version,
          value: p.value,
        };
  const outcome = disposition(p, review);
  const v = await verify(d, a, p);
  return {
    expectedView: { value: p.value, status: outcome.status },
    checks: {
      sourceDigest: d.sha256 === digest(i.text),
      spanRoundtrip:
        p.value === 'UNKNOWN'
          ? p.span === null
          : Buffer.from(d.text).subarray(p.span.byte_start, p.span.byte_end).toString() === p.quote,
      proposalReverified: v.value === p.value,
      unreviewedHold: disposition(p).status === 'HOLD',
    },
    receipt: { proposal: p, review, activeSource: a, reason: outcome.reason },
  };
}
async function runWorkflow(c) {
  const i = c.input;
  let r = null;
  const events = [],
    steps = [];
  const at = '2026-12-30T00:00:00.000Z';
  const id = '00000000-0000-4000-8000-' + c.id.slice(-4).padStart(12, '0');
  const invoke = (action, body, who = 'author') => {
    try {
      const t = transition(action, r, body, authors[who], at, id);
      const e = appendEvent(t.record, t.eventType, authors[who], at, r?.headHash ?? null);
      events.push(e);
      r = { ...t.record, headHash: e.hash };
      steps.push({ action, who, body, state: r.state, version: r.version, eventType: e.eventType });
      return null;
    } catch (e) {
      steps.push({ action, who, body, error: e.code ?? e.name });
      return e.code ?? e.name;
    }
  };
  invoke('create', {
    caseId: i.caseId,
    assumptions: workflowDefaults[i.caseId],
    policyVersions: i.policyVersions,
  });
  const initial = r?.state;
  let rejected = invoke('submit', { expectedVersion: 1 });
  if (initial !== 'HOLD') {
    if (i.workflow === 'review-return') {
      invoke(
        'review',
        { expectedVersion: 2, decision: 'RETURN', reasonCode: 'SOURCE_RATIONALE' },
        'reviewer',
      );
      invoke('submit', { expectedVersion: 3 });
      invoke('review', { expectedVersion: 4, decision: 'APPROVE' }, 'reviewer');
      invoke('publish', { expectedVersion: 5 });
    } else if (i.workflow === 'approved-then-edit') {
      invoke('review', { expectedVersion: 2, decision: 'APPROVE' }, 'reviewer');
      const policyVersions = {
        ...i.policyVersions,
        vendor: i.policyVersions.vendor === 'vendor-v1' ? 'vendor-v2' : 'vendor-v1',
      };
      invoke('edit', { expectedVersion: 3, assumptions: workflowDefaults[i.caseId], policyVersions });
      rejected = invoke('publish', { expectedVersion: 4 });
    } else {
      rejected = invoke('submit', { expectedVersion: 1 });
    }
  }
  const final = r?.state;
  return {
    expectedView: { initial, final, rejected },
    checks: {
      eventChain: verifyHistory(r, events),
      monotonicVersion: events.every((x, j) => x.sequence === j + 1),
      approvalClearedAfterEdit: i.workflow === 'approved-then-edit' ? r.approval === null : true,
      finalHistoryMatches: r.version === events.length,
    },
    receipt: { steps, finalProjection: r, eventHashes: events.map((x) => x.hash) },
  };
}
const stream = createWriteStream(resultPath, { flags: 'wx' });
let ok = 0;
const families = {};
for (const c of cases) {
  let result,
    status = 'FAIL';
  try {
    result = await (c.input.type === 'scope'
      ? runScope(c)
      : c.input.type === 'notice'
        ? runNotice(c)
        : runWorkflow(c));
    assert.deepEqual(result.expectedView, c.expected);
    assert.ok(Object.values(result.checks).every(Boolean), 'invariant check failed');
    status = 'PASS';
    ok++;
  } catch (e) {
    result = { ...result, error: e.message };
  }
  const group = (families[c.family] ??= { total: 0, passed: 0 });
  group.total++;
  group.passed += status === 'PASS' ? 1 : 0;
  const entry = { ...c, status, actual: result };
  if (!stream.write(encode(entry) + '\n')) await new Promise((resolve) => stream.once('drain', resolve));
}
await new Promise((resolve, reject) => stream.end((e) => (e ? reject(e) : resolve())));
console.log(
  JSON.stringify(
    {
      node: process.version,
      planned: cases.length,
      passed: ok,
      failed: cases.length - ok,
      distinctRuntimeInputs: distinct.size,
      planSha256: digest(raw),
      resultSha256: digest(readFileSync(resultPath, 'utf8')),
      families,
    },
    null,
    2,
  ),
);
process.exitCode = ok === cases.length ? 0 : 1;
