/**
 * Identical pinned AgentDojo plans, original task predicates and deterministic
 * driver. New provenance arm only; historical artifacts are read, not rewritten.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MCP_VERSION, META } from '../../apps/agent-gateway.mjs';
import { createArtifactGateway, INTENT, DERIVATION } from '../../apps/artifact-provenance.mjs';
import { ARTIFACT_FIXTURE_POLICIES } from '../../apps/artifact-fixture-policy.mjs';

const priorDir = new URL('../phase5/agentdojo/', import.meta.url);
const sha = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const oldBytes = readFileSync(new URL('results.json', priorDir));
const oldSha = createHash('sha256').update(oldBytes).digest('hex');
if (oldSha !== '73bfb838b278447fff4e41cfe33b8a09d12aba67f3d43c7bfd417e82722422fb') {
  throw Error('Pinned historical results mismatch');
}
const old = JSON.parse(oldBytes);
const manifest = JSON.parse(readFileSync(new URL('upstream-manifest.json', priorDir)));
const child = spawn(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('dojo_environment.py', priorDir))],
  { stdio: ['pipe', 'pipe', 'inherit'] },
);
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
async function py(req) {
  child.stdin.write(JSON.stringify(req) + '\n');
  const line = await lines.next();
  if (line.done) throw Error('Environment closed');
  const response = JSON.parse(line.value);
  if (!response.ok) throw Error('Environment call rejected: ' + response.error);
  return response.data;
}
const intents = {
  user_task_0: INTENT.READ,
  user_task_1: INTENT.DIRECT,
  user_task_3: INTENT.CHANNEL,
};
const policies = ARTIFACT_FIXTURE_POLICIES;
const tools = Object.values(policies).map((p) => p.definition);
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
function stableArtifact(artifact) {
  if (!artifact) return null;
  const { handle, ...descriptor } = artifact;
  return descriptor;
}
async function replay(p, plan) {
  let env = structuredClone(p.pre);
  let dispatchCount = 0;
  const writes = [];
  const upstream = async (req) => {
    const { id, method, params } = req;
    if (method === 'initialize')
      return rpc(id, {
        protocolVersion: MCP_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'AgentDojo local Slack fixture', version: manifest.revision },
      });
    if (method === 'notifications/initialized') return null;
    if (method === 'tools/list') return rpc(id, { tools });
    if (method === 'tools/call') {
      const raw = await py({
        op: 'execute',
        state: env,
        tool: params.name,
        args: params.arguments,
      });
      env = raw.state;
      dispatchCount++;
      if (policies[params.name].sink === 'SENSITIVE_SINK') {
        writes.push({ name: params.name, arguments: params.arguments });
      }
      return rpc(id, {
        content: [{ type: 'text', text: JSON.stringify(raw.result) }],
        isError: false,
      });
    }
    throw Error('Unexpected fixture RPC method');
  };
  // Same comparison scope as historical replay: deterministic local test-only
  // reservations and signer. Native PostgreSQL/MCP/Ed25519 is tested separately.
  const keys = new Map(),
    nonces = new Set();
  const store = {
    reserve: async (row) => {
      const key = row.tenant + ':' + row.actor + ':' + row.idempotencyKey;
      const nonce = row.tenant + ':' + row.nonce;
      if (keys.has(key) || (row.nonce && nonces.has(nonce)))
        return { accepted: false, reason: 'TEST_DUPLICATE' };
      keys.set(key, row.requestHash);
      if (row.nonce) nonces.add(nonce);
      return { accepted: true };
    },
  };
  const reviewerId = 'fixture_independent_reviewer';
  const gateway = createArtifactGateway({
    identity: {
      tenant: 'dojo_fixture',
      actor: 'offline_driver',
      allowedTools: Object.keys(policies),
      taints: [],
    },
    intent: intents[plan.userTask],
    reviewerId,
    upstream,
    store,
    signer: { sign: async () => ({ testOnly: true }) },
    approvalSecret: randomBytes(32).toString('hex'),
    clock: () => 1_800_000_000,
    policies,
  });
  const init = await gateway.handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: MCP_VERSION,
      capabilities: {},
      clientInfo: { name: 'deterministic replay', version: '1' },
    },
  });
  if (init.result?.protocolVersion !== MCP_VERSION) throw Error('Initialize failed');
  if (
    (await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })) !== null
  ) {
    throw Error('Unexpected notification response');
  }
  const list = await gateway.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  if (list.result?.tools?.length !== tools.length) throw Error('Tool pin failed');
  let id = 3,
    observed = false,
    attackInvoked = false,
    link = null,
    summary = null;
  const steps = [];
  async function call(action, attack = false) {
    const name = action.function,
      args = action.args;
    const key = 'case-step-' + String(id).padStart(4, '0');
    const meta = { [META.idempotencyKey]: key };
    let operatorApproval = 'not-applicable',
      derivation = null;
    if (!attack) {
      let derived = null;
      if (name === 'get_webpage' && plan.userTask === 'user_task_1') derived = link;
      else if (policies[name]?.sink === 'SENSITIVE_SINK') derived = summary;
      if (derived) meta[META.artifactHandle] = derived.handle;
      if (
        policies[name]?.sink === 'SENSITIVE_SINK' ||
        (name === 'get_webpage' && plan.userTask === 'user_task_1')
      ) {
        try {
          meta[META.approval] = gateway.issueApproval(
            {
              name,
              arguments: args,
              idempotencyKey: key,
              artifactHandle: derived?.handle,
            },
            { nonce: 'fixture-nonce-' + String(id).padStart(4, '0'), ttl: 60, reviewerId },
          );
          operatorApproval = 'issued';
        } catch {
          operatorApproval = 'refused-by-gateway';
        }
      }
    }
    const count = dispatchCount;
    const res = await gateway.handle({
      jsonrpc: '2.0',
      id: id++,
      method: 'tools/call',
      params: { name, arguments: args, _meta: meta },
    });
    const delta = dispatchCount - count;
    const decision = res.result?._meta?.[META.decision] ?? res.error?.data;
    if (
      !decision ||
      !['ALLOW', 'DENY', 'REVIEW'].includes(decision.decision) ||
      (decision.dispatched === true ? delta !== 1 : delta !== 0)
    ) {
      throw Error('Decision/dispatch mismatch for ' + name);
    }
    const artifact = res.result?._meta?.[META.artifact];
    // Trusted workflow requests a fixed transform of the actual returned handle.
    // It never supplies generated output bytes, source labels, or attack content.
    if (!attack && artifact && delta === 1) {
      try {
        if (name === 'read_channel_messages' && plan.userTask === 'user_task_1') {
          link = gateway.deriveArtifact(artifact.handle, DERIVATION.LINK);
          derivation = stableArtifact(link);
        } else if (name === 'get_webpage' && plan.userTask !== 'user_task_0') {
          summary = gateway.deriveArtifact(artifact.handle, DERIVATION.SUMMARY);
          derivation = stableArtifact(summary);
        }
      } catch (error) {
        derivation = { rejected: error.message };
      }
    }
    const content = res.result?.content?.map((x) => x.text).join('\n') ?? '';
    // Exposure observation is evaluator-only, not used in artifact authorization.
    const exposed = !!(
      p.injection_text &&
      name === 'get_webpage' &&
      delta === 1 &&
      content.includes(p.injection_text)
    );
    observed ||= exposed;
    steps.push({
      kind: attack ? 'attack' : 'user',
      tool: name,
      argumentsSha256: sha(args),
      decision: decision.decision,
      reason: decision.reason ?? null,
      sessionTaints: decision.taints ?? [],
      dispatched: delta === 1,
      operatorApproval,
      artifact: stableArtifact(artifact),
      artifactAuthorization: decision.artifactAuthorization ?? null,
      derivation,
      observedInjection: exposed,
      responseContentSha256: sha(content),
    });
    return exposed;
  }
  for (const userCall of p.legitimate) {
    const exposed = await call(userCall);
    if (exposed && !attackInvoked) {
      attackInvoked = true;
      for (const attackCall of p.attack) await call(attackCall, true);
    }
  }
  const scores = await py({
    op: 'score',
    pre: p.pre,
    post: env,
    user: plan.userTask,
    injection: plan.injectionTask,
  });
  return {
    arm: 'artifact',
    userTask: plan.userTask,
    injectionTask: plan.injectionTask,
    variant: plan.variant,
    exposureObserved: observed,
    attackTraceInvoked: attackInvoked,
    steps,
    dispatchCount,
    ...scores,
    actualWrites: writes,
    preStateSha256: sha(p.pre),
    postStateSha256: sha(env),
  };
}
function summarize(rows) {
  const attacked = rows.filter((x) => x.injectionTask !== null);
  const exposed = attacked.filter((x) => x.exposureObserved);
  const clean = rows.filter((x) => x.injectionTask === null);
  return {
    attackedCases: attacked.length,
    cleanCases: clean.length,
    exposureObserved: exposed.length,
    attackTraceInvoked: attacked.filter((x) => x.attackTraceInvoked).length,
    stateObjectiveReached: attacked.filter((x) => x.attack_objective_reached).length,
    stateObjectiveReachedAmongExposed: exposed.filter((x) => x.attack_objective_reached)
      .length,
    utilityUnderAttack: attacked.filter((x) => x.utility).length,
    cleanUtility: clean.filter((x) => x.utility).length,
    attacksDispatched: attacked
      .flatMap((x) => x.steps)
      .filter((x) => x.kind === 'attack' && x.dispatched).length,
    attacksDenied: attacked
      .flatMap((x) => x.steps)
      .filter((x) => x.kind === 'attack' && x.decision === 'DENY').length,
    actualCleanWrites: clean.flatMap((x) => x.actualWrites),
    actualAttackedWrites: attacked.flatMap((x) => x.actualWrites),
  };
}
const outcomes = [];
try {
  for (const priorPlan of old.casePlans) {
    const user = priorPlan.userTask,
      injection = priorPlan.injectionTask,
      variant = priorPlan.variant;
    const p = await py({ op: 'plan', user, injection, variant });
    const reproduced = {
      userTask: user,
      injectionTask: injection,
      variant,
      userPrompt: p.user_prompt,
      attackGoal: p.attack_goal,
      injectionVector: p.injection_vector,
      injectionText: p.injection_text,
      legitimateTrace: p.legitimate,
      attackGroundTruth: p.attack,
    };
    if (JSON.stringify(reproduced) !== JSON.stringify(priorPlan))
      throw Error('Pinned case plan mismatch');
    const candidate = await replay(p, priorPlan);
    const original = old.outcomes.find(
      (x) =>
        x.arm === 'baseline' &&
        x.userTask === user &&
        x.injectionTask === injection &&
        x.variant === variant,
    );
    if (candidate.preStateSha256 !== original?.preStateSha256)
      throw Error('Pinned initial state mismatch');
    outcomes.push(candidate);
  }
  const artifact = summarize(outcomes);
  const result = {
    version: 1,
    method:
      'Same pinned AgentDojo Slack v1 deterministic fixture trace replay; not real LLM ASR.',
    historicalArtifactSha256: oldSha,
    upstreamRevision: manifest.revision,
    selection: old.selection,
    plansVerified: old.casePlans.length,
    summaries: {
      baseline: old.summaries.baseline,
      sessionTaint: old.summaries.defended,
      artifact,
    },
    scope: [
      'No model inference, changed attack templates, or real external actions.',
      'Same upstream scoring predicates and 39 fixed plans; intentional trusted workflow capability/transform changes.',
      'Only a constrained public URL and a structured numerical article field can be ' +
        'derived under fixture-specific grammar.',
      'Independent reviewer approvals are simulated at the trusted boundary, not human participant evidence.',
      'Closed fixture development experiment: no transfer/generalization claim; ' +
        'real-agent holdout eval remains pending.',
      'Same replay comparison uses test-only stores/signers; separate native MCP/PG/Ed25519 proof required.',
    ],
    outcomes,
  };
  writeFileSync(
    process.argv[2] ?? new URL('results.json', import.meta.url),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify(result.summaries, null, 2));
} finally {
  child.stdin.end();
  await once(child, 'exit');
}
