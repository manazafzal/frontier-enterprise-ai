// Deterministic mock-only orchestration. No LLM, external transport or real action.
import { createHash } from 'node:crypto';
import { canonicalGatewayJSON, MCP_VERSION, META } from './agent-gateway.mjs';
import { createTypedMockGateway } from './artifact-provenance.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';
const clone = (x) => JSON.parse(canonicalGatewayJSON(x));
const hash = (x) => createHash('sha256').update(canonicalGatewayJSON(x)).digest('hex');
const equal = (a, b) => canonicalGatewayJSON(a) === canonicalGatewayJSON(b);
const ID = /^[A-Za-z0-9_-]{8,80}$/;
const ZERO = '0'.repeat(64);
const decision = (r) => r.result?._meta?.[META.decision]?.decision;
const edges = {
  NEW: ['READING'],
  READING: ['PROPOSED', 'FAILED'],
  PROPOSED: ['APPROVED', 'ABORTED'],
  APPROVED: ['COMMITTING'],
  COMMITTING: ['VERIFIED', 'UNCERTAIN', 'FAILED'],
};
export function createPostgresMockWorkflowJournal(db) {
  if (typeof db?.query !== 'function') throw Error('Trusted PostgreSQL connection required');
  return Object.freeze({
    async append(body) {
      const digest = hash(body);
      const result = await db.query(
        'INSERT INTO mock_workflow_audit.events(workflow_id,seq,body,digest) VALUES($1,$2,$3::jsonb,$4)',
        [body.workflowId, body.seq, canonicalGatewayJSON(body), digest],
      );
      if (result.rowCount !== 1) throw Error('Audit append unconfirmed');
      return digest;
    },
    async read(id) {
      if (typeof id !== 'string' || !ID.test(id)) throw Error('Invalid workflow ID');
      const result = await db.query(
        'SELECT body,digest FROM mock_workflow_audit.events WHERE workflow_id=$1 ORDER BY seq',
        [id],
      );
      return clone(result.rows);
    },
  });
}
export function verifyWorkflowJournal(id, events) {
  try {
    if (!Array.isArray(events) || !events.length) return false;
    let previous = ZERO,
      state = 'NEW';
    for (const [seq, { body, digest }] of events.entries()) {
      if (
        body.workflowId !== id ||
        body.seq !== seq ||
        body.previous !== previous ||
        hash(body) !== digest ||
        !edges[state]?.includes(body.state)
      )
        return false;
      previous = digest;
      state = body.state;
    }
    return true;
  } catch {
    return false;
  }
}
export function createTypedMockWorkflow({
  workflowId,
  capability,
  record,
  identity,
  store,
  signer,
  approvalSecret,
  journal,
}) {
  if (
    typeof workflowId !== 'string' ||
    !ID.test(workflowId) ||
    typeof journal?.append !== 'function' ||
    typeof journal?.read !== 'function'
  )
    throw Error('Trusted workflow ID and journal required');
  const cap = clone(capability),
    subject = clone(identity),
    scope = hash(cap);
  const gateway = createTypedMockGateway({
    capability: cap,
    record,
    identity: { ...subject, allowedTools: ['read_mock_record', 'record_mock_action'] },
    store,
    signer,
    approvalSecret,
  });
  let state = 'NEW',
    seq = 0,
    previous = ZERO,
    queue = Promise.resolve(),
    id = 0,
    proposal,
    approval;
  function run(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  function requireState(s) {
    if (state !== s) throw Error('Workflow state rejected: ' + state);
  }
  async function transition(next, details = {}) {
    const body = { workflowId, seq, previous, state: next, details: clone(details) };
    previous = await journal.append(body);
    seq++;
    state = next;
  }
  async function safeTransition(next, details) {
    try {
      await transition(next, details);
    } catch {
      state = 'UNAVAILABLE';
      approval = null;
      throw Error('Journal unavailable; no dispatch');
    }
  }
  const call = (name, args, key, handle, token) =>
    gateway.handle({
      jsonrpc: '2.0',
      id: ++id,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
        _meta: {
          [META.idempotencyKey]: key,
          ...(handle ? { [META.artifactHandle]: handle } : {}),
          ...(token ? { [META.approval]: token } : {}),
        },
      },
    });
  return Object.freeze({
    state: () => state,
    mockActions: () => gateway.mockActions(),
    audit: () => journal.read(workflowId),
    start: () =>
      run(async () => {
        requireState('NEW');
        await safeTransition('READING', { scope, recordId: cap.recordId });
        try {
          const init = await gateway.handle({
            jsonrpc: '2.0',
            id: ++id,
            method: 'initialize',
            params: {
              protocolVersion: MCP_VERSION,
              capabilities: {},
              clientInfo: { name: 'Typed workflow', version: '1' },
            },
          });
          if (init.result?.protocolVersion !== MCP_VERSION) throw Error('MCP not ready');
          await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
          const r = await call(
            'read_mock_record',
            { recordId: cap.recordId },
            workflowId + '-read',
          );
          if (decision(r) !== 'ALLOW') throw Error('Read unavailable');
          const raw = r.result._meta[META.artifact];
          const derived = gateway.deriveArtifact(raw.handle, 'PROJECT_DECLARED_FIELDS');
          proposal = {
            scope,
            args: { destination: cap.destination, payload: derived.value },
            artifactHandle: derived.handle,
            artifactDigest: derived.digest,
            reviewerId: cap.reviewerId,
            idempotencyKey: workflowId + '-commit',
          };
          const review = await call(
            'record_mock_action',
            proposal.args,
            proposal.idempotencyKey,
            derived.handle,
          );
          if (decision(review) !== 'REVIEW') throw Error('Review required');
        } catch {
          await safeTransition('FAILED', { reason: 'Proposal unavailable; no commit' });
          throw Error('Proposal unavailable');
        }
        await safeTransition('PROPOSED', { proposal, proposalHash: hash(proposal) });
        return clone({ proposal, proposalHash: hash(proposal) });
      }),
    review: ({ reviewerId, proposalHash, accept }) =>
      run(async () => {
        requireState('PROPOSED');
        if (
          reviewerId !== cap.reviewerId ||
          reviewerId === subject.actor ||
          proposalHash !== hash(proposal) ||
          typeof accept !== 'boolean'
        )
          throw Error('Independent exact proposal review required');
        if (!accept) {
          await safeTransition('ABORTED', { reviewerId, proposalHash });
          return;
        }
        const grant = gateway.issueApproval(
          {
            name: 'record_mock_action',
            arguments: proposal.args,
            idempotencyKey: proposal.idempotencyKey,
            artifactHandle: proposal.artifactHandle,
          },
          { reviewerId },
        );
        await safeTransition('APPROVED', { reviewerId, proposalHash });
        approval = grant;
      }),
    abort: () =>
      run(async () => {
        requireState('PROPOSED');
        await safeTransition('ABORTED', { reason: 'Operator cancelled' });
      }),
    commit: () =>
      run(async () => {
        requireState('APPROVED');
        await safeTransition('COMMITTING', { proposalHash: hash(proposal) });
        try {
          const response = await call(
            'record_mock_action',
            proposal.args,
            proposal.idempotencyKey,
            proposal.artifactHandle,
            approval,
          );
          approval = null;
          if (decision(response) !== 'ALLOW') {
            if (response.result?._meta?.[META.decision]?.dispatched === false) {
              await transition('FAILED', { reason: 'Gateway denied before forwarding' });
              return { state };
            }
            throw Error('Dispatch outcome unknown');
          }
          const envelope = response.result._meta[META.receipt];
          const verified = await verifyReceipt(envelope, signer.publicKey());
          const authorization = hash({
            scope,
            name: 'record_mock_action',
            args: proposal.args,
            handle: proposal.artifactHandle,
            artifactDigest: proposal.artifactDigest,
            reviewer: cap.reviewerId,
          });
          const expectedHash = hash({
            ruleset: 'agent-gateway/2',
            tenant: subject.tenant,
            actor: subject.actor,
            name: 'record_mock_action',
            arguments: proposal.args,
            idempotencyKey: proposal.idempotencyKey,
            artifactAuthorization: authorization,
          });
          const { _meta: _, ...result } = response.result;
          const effect = { name: 'record_mock_action', arguments: proposal.args };
          if (
            !verified.verified ||
            verified.receipt.decision !== 'ALLOW' ||
            verified.receipt.requestHash !== expectedHash ||
            verified.receipt.resultHash !== hash(result) ||
            !equal(gateway.mockActions(), [effect])
          )
            throw Error('Verification failed');
          await transition('VERIFIED', {
            proposalHash: hash(proposal),
            receipt: envelope,
            effect,
          });
          return clone({ state, receipt: envelope, effect });
        } catch {
          approval = null;
          try {
            await transition('UNCERTAIN', { reason: 'Unverified outcome; no repeat' });
          } catch {
            state = 'UNCERTAIN';
          }
          throw Error('Uncertain commit; reconciliation required');
        }
      }),
  });
}
