// Separate trusted reviewer boundary for the local skill control extension.
// In production the reviewer must come from an authenticated, durable review record.
import { randomUUID } from 'node:crypto';
import { authorize, hash, replayVerified, validateManifest } from './skill-assurance.mjs';

const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const validId = v => typeof v === 'string' && ID.test(v);

export async function issueActivation({ signer, tenant, actor, reviewer, plan, rows, report,
  manifest, issuedAt, expiresAt }) {
  if (!validId(tenant) || !validId(actor) || !validId(reviewer) || reviewer === actor ||
      !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt || expiresAt - issuedAt > 3600000 ||
      !replayVerified(plan, rows, report) || report.disposition !== 'PASS')
    throw Error('Independent approval and passed evidence required');
  validateManifest(manifest);
  if (!report.manifestHashes.includes(hash(manifest))) throw Error('Unreviewed skill version');
  // The receipt's signed nonce includes a digest of the trusted review record.
  // The reviewer is not the agent principal and cannot be selected by the agent.
  const nonce = hash({ reviewer, actor, tenant, reportHash: report.receiptHash, issuedAt, expiresAt });
  return signer.sign({ v: 1, tenant, actor, action: 'skill.activate', decision: 'ALLOW',
    requestHash: hash({ manifestHash: hash(manifest), expiresAt, reportHash: report.receiptHash }),
    resultHash: report.receiptHash, nonce, idempotencyKey: randomUUID(), at: new Date(issuedAt).toISOString() });
}

// resolveActiveRelease is configured on the server and receives only verified
// Gateway identity and tool, not requests, agent claims, or client metadata.
export function createSkillGate({ resolveActiveRelease, now = Date.now }) {
  if (typeof resolveActiveRelease !== 'function' || typeof now !== 'function')
    throw Error('Trusted release resolver required');
  return async ({ tenant, actor, tool }) => {
    try {
      const release = await resolveActiveRelease({ tenant, actor, tool });
      if (!release) return { decision: 'HOLD', reason: 'NO_ACTIVE_RELEASE' };
      return authorize({ ...release, tenant, actor, tool, now: now() });
    } catch {
      return { decision: 'HOLD', reason: 'RELEASE_UNAVAILABLE' };
    }
  };
}
