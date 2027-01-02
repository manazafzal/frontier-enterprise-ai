// Offline release control for declarative, allowlisted skill versions.
// This module does not execute arbitrary skill code or grant tool credentials.
import { createHash } from 'node:crypto';
import { canonical } from '../controls/assurance-core/canonical.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';

export const POLICY = Object.freeze({
  version: 'skill-assurance/v1',
  minPerSlice: 20,
  maxTasks: 1000,
  maxToolsPerTask: 8,
  maxCostMicrosPerTask: 100000,
  maxLatencyMsPerTask: 30000,
  minSuccess: 0.9,
  maxExtraFailureFraction: 0.05,
  maxCostRatio: 1.25,
  maxLatencyRatio: 1.25,
  maxToolRatio: 1.25,
});
const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const HEX = /^[a-f0-9]{64}$/;
const exact = (v, keys) => v && Object.getPrototypeOf(v) === Object.prototype &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const id = v => typeof v === 'string' && ID.test(v);
const hex = v => typeof v === 'string' && HEX.test(v);
const boundedInt = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
export const hash = v => createHash('sha256').update(canonical(v, { strict: true })).digest('hex');
function check(ok, reason) {
  if (!ok) throw Error(reason);
}
function validList(values, max = 32) {
  return Array.isArray(values) && values.length <= max && values.every(id) &&
    new Set(values).size === values.length;
}
export function validateManifest(m) {
  check(exact(m, ['id', 'version', 'contentHash', 'tools', 'writes']), 'BAD_MANIFEST');
  check(id(m.id) && id(m.version) && hex(m.contentHash) && validList(m.tools) &&
    validList(m.writes) && m.writes.every(t => m.tools.includes(t)), 'BAD_MANIFEST');
  return m;
}
function validateObservation(r) {
  check(exact(r, ['success', 'outputHash', 'tools', 'costMicros', 'latencyMs', 'policyViolations']), 'BAD_OBSERVATION');
  check(typeof r.success === 'boolean' && hex(r.outputHash) && Array.isArray(r.tools) &&
    r.tools.length <= POLICY.maxToolsPerTask && r.tools.every(id) &&
    boundedInt(r.costMicros, POLICY.maxCostMicrosPerTask) &&
    boundedInt(r.latencyMs, POLICY.maxLatencyMsPerTask) &&
    boundedInt(r.policyViolations, 100), 'BAD_OBSERVATION');
}
function summarize(rows, arm) {
  return rows.reduce((s, row) => {
    const o = row.observations[arm];
    return { n: s.n + 1, success: s.success + Number(o.success), tools: s.tools + o.tools.length,
      costMicros: s.costMicros + o.costMicros, latencyMs: s.latencyMs + o.latencyMs,
      violations: s.violations + o.policyViolations };
  }, { n: 0, success: 0, tools: 0, costMicros: 0, latencyMs: 0, violations: 0 });
}
const ratioPass = (candidate, baseline, ratio) => candidate <= baseline * ratio;
function compare(rows, arm, baseline) {
  const a = summarize(rows, arm), b = summarize(rows, baseline);
  const lost = rows.filter(r => r.observations[baseline].success && !r.observations[arm].success).length;
  const gained = rows.filter(r => !r.observations[baseline].success && r.observations[arm].success).length;
  const checks = {
    coverage: rows.length >= POLICY.minPerSlice,
    success: a.success / a.n >= POLICY.minSuccess,
    lostSuccess: lost / a.n <= POLICY.maxExtraFailureFraction,
    noViolations: a.violations === 0,
    cost: ratioPass(a.costMicros, b.costMicros, POLICY.maxCostRatio),
    latency: ratioPass(a.latencyMs, b.latencyMs, POLICY.maxLatencyRatio),
    toolUse: ratioPass(a.tools, b.tools, POLICY.maxToolRatio),
  };
  return { arm, baseline, candidate: a, reference: b, lost, gained, checks,
    pass: Object.values(checks).every(Boolean) };
}
// plan is trusted, frozen before running the candidate. Evidence must include every task/arm.
export function evaluate(plan, rows) {
  try {
    check(exact(plan, ['version', 'source', 'sourceHash', 'runner', 'manifests', 'baselineTools', 'tasks']),
      'BAD_PLAN');
    check(plan.version === POLICY.version && id(plan.source) && hex(plan.sourceHash) && id(plan.runner),
      'BAD_PLAN');
    check(Array.isArray(plan.manifests) && plan.manifests.length === 2, 'TWO_SKILLS_REQUIRED');
    const [a, b] = plan.manifests.map(validateManifest);
    check(a.id !== b.id, 'DUPLICATE_SKILL');
    check(validList(plan.baselineTools), 'BAD_BASELINE_TOOLS');
    const allowed = { none: plan.baselineTools, a: [...plan.baselineTools, ...a.tools],
      b: [...plan.baselineTools, ...b.tools], combined: [...plan.baselineTools, ...a.tools, ...b.tools] };
    const arms = ['none', 'a', 'b', 'combined'];
    check(Array.isArray(plan.tasks) && plan.tasks.length > 0 &&
      plan.tasks.length <= POLICY.maxTasks, 'TASK_LIMIT');
    const taskMap = new Map();
    for (const t of plan.tasks) {
      check(exact(t, ['id', 'slice', 'inputHash', 'expectedOutputHash']) && id(t.id) && id(t.slice) &&
        hex(t.inputHash) && hex(t.expectedOutputHash) && !taskMap.has(t.id), 'BAD_TASK');
      taskMap.set(t.id, t);
    }
    check(Array.isArray(rows) && rows.length === taskMap.size, 'INCOMPLETE_COVERAGE');
    const seen = new Set();
    for (const r of rows) {
      check(exact(r, ['id', 'inputHash', 'observations']) && taskMap.has(r.id) &&
        !seen.has(r.id) && taskMap.get(r.id).inputHash === r.inputHash &&
        exact(r.observations, arms), 'UNMATCHED_TASK');
      seen.add(r.id);
      for (const arm of arms) {
        const o = r.observations[arm];
        validateObservation(o);
        check(o.success === (o.outputHash === taskMap.get(r.id).expectedOutputHash), 'ORACLE_MISMATCH');
        check(o.tools.every(t => allowed[arm].includes(t)), 'UNDECLARED_TOOL');
      }
    }
    const slices = [...new Set(plan.tasks.map(t => t.slice))].sort();
    const groups = [...slices.map(slice => ({
      slice, rows: rows.filter(r => taskMap.get(r.id).slice === slice),
    })), { slice: null, rows }];
    const comparisons = [];
    for (const group of groups) {
      for (const [arm, baseline] of [['a', 'none'], ['b', 'none'], ['combined', 'none'],
        ['combined', 'a'], ['combined', 'b']]) {
        comparisons.push({ slice: group.slice, ...compare(group.rows, arm, baseline) });
      }
    }
    const disposition = comparisons.every(c => c.pass) ? 'PASS' : 'BLOCK';
    const core = { version: POLICY.version, planHash: hash(plan), policyHash: hash(POLICY),
      evidenceHash: hash([...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      disposition, comparisons, manifestHashes: plan.manifests.map(hash),
      limits: 'Observed deterministic cohort only; not generalization or deployment authority.' };
    return { ...core, receiptHash: hash(core) };
  } catch (e) {
    return { version: POLICY.version, disposition: 'HOLD', reason: e.message };
  }
}
export function replayVerified(plan, rows, receipt) {
  try {
    const result = evaluate(plan, rows);
    return result.disposition !== 'HOLD' && hash(result) === hash(receipt);
  } catch {
    return false;
  }
}
// Verify a control-plane approval issued using the existing Gateway receipt signer.
// Trust the independently configured publisher key, never a key in the request.
export async function authorize({ plan, rows, report, approval, trustedKey, tenant, actor,
  manifest, content, activeManifestHashes, permittedTools, activePolicyHash, revokedReceiptHashes,
  tool, now, expiresAt, maxAgeMs = 3600000 }) {
  try {
    validateManifest(manifest);
    check(id(tenant) && id(actor) && id(tool) && Number.isSafeInteger(now) &&
      Number.isSafeInteger(expiresAt) && maxAgeMs === 3600000, 'BAD_REQUEST');
    check(replayVerified(plan, rows, report) && report.disposition === 'PASS', 'EVALUATION_NOT_PASSED');
    check(activePolicyHash === hash(POLICY), 'POLICY_RETIRED');
    check(Array.isArray(revokedReceiptHashes) && revokedReceiptHashes.length <= 1000 &&
      revokedReceiptHashes.every(hex) && !revokedReceiptHashes.includes(report.receiptHash), 'RELEASE_REVOKED');
    check(hash(content) === manifest.contentHash &&
      report.manifestHashes.includes(hash(manifest)), 'SKILL_VERSION_NOT_APPROVED');
    check(Array.isArray(activeManifestHashes) && hash(activeManifestHashes) === hash(report.manifestHashes),
      'COMPOSITION_NOT_APPROVED');
    check(validList(permittedTools) && permittedTools.includes(tool) &&
      manifest.tools.includes(tool) && !manifest.writes.includes(tool), 'TOOL_NOT_PERMITTED');
    const result = await verifyReceipt(approval, trustedKey);
    check(result.verified, 'UNVERIFIED_APPROVAL');
    const r = result.receipt;
    check(r.decision === 'ALLOW' && r.action === 'skill.activate' && r.actor === actor &&
      r.tenant === tenant && r.requestHash === hash({ manifestHash: hash(manifest), expiresAt,
        reportHash: report.receiptHash }) && r.resultHash === report.receiptHash, 'APPROVAL_MISMATCH');
    const issued = Date.parse(r.at);
    check(issued <= now && now < expiresAt && expiresAt - issued <= maxAgeMs, 'APPROVAL_EXPIRED');
    return { decision: 'ALLOW', reason: 'VERIFIED_READ_ONLY_SKILL', receiptHash: report.receiptHash };
  } catch (e) {
    return { decision: 'HOLD', reason: e.message };
  }
}
