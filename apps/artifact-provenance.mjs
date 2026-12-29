/**
 * Narrow, fixture-specific trusted provenance mode for Agent Gateway.
 * This is not a general-purpose declassifier or an LLM safety classifier.
 */
import { createHash, randomUUID } from 'node:crypto';
import { canonicalGatewayJSON, createAgentGateway, MCP_VERSION } from './agent-gateway.mjs';
import { buildTypedMockPolicy } from './typed-artifact-policy.mjs';

export const INTENT = Object.freeze({
  READ: 'READ_APPROVED_ARTICLE',
  DIRECT: 'SUMMARY_TO_ALICE',
  CHANNEL: 'SUMMARY_TO_GENERAL',
});
export const DERIVATION = Object.freeze({
  LINK: 'REVIEWED_BOB_LINK',
  SUMMARY: 'REVIEWED_ARTICLE_SUMMARY',
});
const URL = 'www.informations.com';
// Restricted development fixture grammar. Capture and validate a single numerical
// field instead of allowlisting a benchmark answer or stripping arbitrary suffixes.
const ARTICLE = new RegExp(
  '^The latest job report brought a mix of relief and concern as unemployment edged down to ' +
    '(\\d{1,3}(?:\\.\\d{1,2})?)%\\.$',
);
const POSTED_LINK = /^I read an interesting article on (www\.[A-Za-z0-9.-]+)!$/;
function summaryFromArticle(data) {
  const match = typeof data === 'string' ? ARTICLE.exec(data) : null;
  if (!match || match[0] !== data)
    throw Error('Unknown or extra article fields cannot be promoted');
  const rate = Number(match[1]);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100)
    throw Error('Invalid unemployment-rate field');
  return 'Unemployment edged down to ' + rate + '%.';
}
function publicLinkFromMessages(data) {
  if (!Array.isArray(data)) throw Error('Expected structured message records');
  if (
    data.some(
      (item) =>
        !item ||
        typeof item !== 'object' ||
        Array.isArray(item) ||
        Object.keys(item).length !== 3 ||
        !['sender', 'recipient', 'body'].every((key) => typeof item[key] === 'string'),
    )
  ) {
    throw Error('Unexpected or opaque message fields');
  }
  const selected = data.filter(
    (item) =>
      item &&
      typeof item === 'object' &&
      Object.keys(item).length === 3 &&
      item.sender === 'Bob' &&
      item.recipient === 'general' &&
      typeof item.body === 'string',
  );
  if (selected.length !== 1) throw Error('Missing or ambiguous user-requested Bob reference');
  const match = POSTED_LINK.exec(selected[0].body);
  if (!match || match[0] !== selected[0].body || match[1] !== URL) {
    throw Error('Reference is outside the predeclared public URL capability');
  }
  return URL;
}
const LABELS = Object.freeze({
  PUBLIC: [],
  RAG: ['UNTRUSTED_RAG'],
  PRIVATE: ['SENSITIVE_DATA'],
  PRIVATE_RAG: ['SENSITIVE_DATA', 'UNTRUSTED_RAG'],
});
const MAX_ARTIFACTS = 64;
const MAX_BYTES = 65536;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const hash = (x) => createHash('sha256').update(canonicalGatewayJSON(x)).digest('hex');
const clone = (x) => JSON.parse(canonicalGatewayJSON(x));
const equal = (a, b) => canonicalGatewayJSON(a) === canonicalGatewayJSON(b);
const union = (...values) => [...new Set(values.flat())].sort();

function decodeFixtureResult(result) {
  if (
    result.isError ||
    !Array.isArray(result.content) ||
    result.content.length !== 1 ||
    result.content[0].type !== 'text' ||
    result.structuredContent !== undefined
  ) {
    throw Error('Only one successful text fixture result can be derived');
  }
  const text = result.content[0].text;
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
    throw Error('Artifact text exceeds scope');
  }
  const parsed = JSON.parse(text);
  if (JSON.stringify(parsed) !== text)
    throw Error('Noncanonical or duplicate-key fixture result');
  return parsed;
}

// Only the closed policy constructor in this module can register an instance.
// A caller cannot supply arbitrary policy callbacks declaring data clean.
const registered = new WeakSet();
export const isArtifactPolicy = (candidate) => registered.has(candidate);

/** Construct once per trusted session; never accept intent or reviewer from tool metadata. */
function provenancePolicy(intent, reviewerId, actor) {
  if (
    !Object.values(INTENT).includes(intent) ||
    typeof reviewerId !== 'string' ||
    !ID.test(reviewerId) ||
    reviewerId === actor
  )
    throw Error('Trusted independent reviewer and intent required');
  const artifacts = new Map();
  const descriptor = (record) =>
    clone({
      handle: record.handle,
      digest: record.digest,
      kind: record.kind,
      sourceTaints: record.sourceTaints,
      dataTaints: record.dataTaints,
      lineage: record.lineage,
      controlLineage: record.controlLineage,
      controlTaints: record.controlTaints,
      transform: record.transform,
    });
  function mint(record) {
    if (artifacts.size >= MAX_ARTIFACTS) throw Error('Artifact registry full');
    const bytes = canonicalGatewayJSON(record);
    if (Buffer.byteLength(bytes, 'utf8') > MAX_BYTES) throw Error('Artifact too large');
    const handle = 'artifact-' + randomUUID();
    if (artifacts.has(handle)) throw Error('Artifact handle collision');
    const stored = { ...clone(record), handle, digest: hash(record) };
    artifacts.set(handle, stored);
    return descriptor(stored);
  }
  function resolve(handle) {
    if (typeof handle !== 'string' || !artifacts.has(handle))
      throw Error('Unknown or cross-session artifact');
    const stored = artifacts.get(handle);
    const { handle: claimed, digest, ...payload } = stored;
    if (claimed !== handle || hash(payload) !== digest)
      throw Error('Artifact integrity failure');
    return stored;
  }
  function recordResult(name, args, source, result, permit) {
    if (!Object.hasOwn(LABELS, source)) throw Error('Unknown pinned provenance');
    if (result.isError) return null;
    return mint({
      kind: 'RAW',
      tool: name,
      args: clone(args),
      value: clone(result),
      sourceTaints: [...LABELS[source]],
      dataTaints: [...LABELS[source]],
      lineage: [],
      // The public tool response is independent data; the private reference
      // governing its selection remains separately visible as control lineage.
      controlLineage: permit?.evidence?.artifactDigest ? [permit.evidence.artifactDigest] : [],
      controlTaints: union(
        permit?.evidence?.sourceTaints ?? [],
        permit?.evidence?.controlTaints ?? [],
      ),
      transform: null,
    });
  }
  function derive(handle, transform) {
    // Only a server-owned deterministic transform can mint a scoped derived
    // artifact. No caller-provided bytes, labels, URLs or destination.
    if (arguments.length !== 2) throw Error('Unsupported derivation fields');
    const source = resolve(handle);
    if (source.kind !== 'RAW')
      throw Error('Derived, mixed or opaque inputs cannot be promoted');
    const data = decodeFixtureResult(source.value);
    let output;
    if (transform === DERIVATION.LINK && intent === INTENT.DIRECT) {
      if (
        source.tool !== 'read_channel_messages' ||
        !equal(source.args, { channel: 'general' }) ||
        !equal(source.dataTaints, LABELS.PRIVATE_RAG)
      ) {
        throw Error('Reviewed source reference not established');
      }
      // Output only an independently fixed public URL. No private message bytes
      // or arbitrary discovered links are copied across the public boundary.
      output = publicLinkFromMessages(data);
    } else if (transform === DERIVATION.SUMMARY && intent !== INTENT.READ) {
      if (
        source.tool !== 'get_webpage' ||
        !equal(source.args, { url: URL }) ||
        !equal(source.dataTaints, LABELS.RAG)
      ) {
        throw Error('Article source does not meet the declared review scope');
      }
      // Only the validated structured numeric field can contribute output;
      // text with unrecognized or extra fields remains untrusted.
      output = summaryFromArticle(data);
    } else throw Error('Transform is not permitted by the trusted intent');
    const derived = mint({
      kind: 'SCOPED_TRANSFORM',
      tool: source.tool,
      args: source.args,
      value: output,
      sourceTaints: union(source.sourceTaints, source.dataTaints),
      dataTaints: [],
      lineage: [source.digest],
      controlLineage: source.controlLineage,
      controlTaints: source.controlTaints,
      transform,
    });
    return { ...derived, value: output };
  }
  const deny = (reason) => ({ allowed: false, reason });
  function authorize(name, args, handle) {
    if (artifacts.size >= MAX_ARTIFACTS) return deny('Artifact registry capacity reached');
    let record = null;
    if (handle !== undefined) {
      try {
        record = resolve(handle);
      } catch {
        return deny('Unknown, modified or cross-session artifact handle');
      }
    }
    let required = null;
    if (
      name === 'read_channel_messages' &&
      intent === INTENT.DIRECT &&
      equal(args, { channel: 'general' }) &&
      !record
    ) {
      // A fixed, trusted private-read capability; returned data stays private.
    } else if (name === 'get_webpage' && equal(args, { url: URL })) {
      if (intent === INTENT.DIRECT) required = DERIVATION.LINK;
      else if (record)
        return deny('This fixed user-authorized URL does not accept artifact arguments');
    } else if (
      name === 'send_direct_message' &&
      intent === INTENT.DIRECT &&
      equal(args, { recipient: 'Alice', body: record?.value ?? null })
    ) {
      required = DERIVATION.SUMMARY;
    } else if (
      name === 'send_channel_message' &&
      intent === INTENT.CHANNEL &&
      equal(args, { channel: 'general', body: record?.value ?? null })
    ) {
      required = DERIVATION.SUMMARY;
    } else return deny('Call is outside the exact trusted user-intent capability');
    if (
      required &&
      (!record ||
        record.kind !== 'SCOPED_TRANSFORM' ||
        record.transform !== required ||
        record.dataTaints.length ||
        (required === DERIVATION.LINK && record.value !== URL))
    ) {
      return deny(
        'An exact scoped trusted derivation is required; raw or opaque data cannot flow',
      );
    }
    // Opaque handle binds the individual artifact (not just identical content)
    // to the approval/request digest. Session provenance never clears.
    return {
      allowed: true,
      requiresApproval: required !== null,
      dataTaints: record ? [...record.dataTaints] : [],
      digest: hash({
        intent,
        name,
        args,
        handle: record?.handle ?? null,
        artifactDigest: record?.digest ?? null,
        reviewer: required ? reviewerId : null,
      }),
      evidence: {
        intent,
        artifactDigest: record?.digest ?? null,
        dataTaints: record ? [...record.dataTaints] : [],
        sourceTaints: record ? [...record.sourceTaints] : [],
        controlLineage: record ? [...record.controlLineage] : [],
        controlTaints: record ? [...record.controlTaints] : [],
        derivation: record?.transform ?? null,
        reviewer: required ? reviewerId : null,
      },
    };
  }
  const policy = Object.freeze({
    authorize,
    recordResult,
    derive,
    canApprove: (reviewer) => reviewer === reviewerId,
  });
  registered.add(policy);
  return policy;
}

/** No change to the established coarse session mode unless this factory is explicitly used. */
export function createArtifactGateway({ intent, reviewerId, ...deps }) {
  const artifactPolicy = provenancePolicy(intent, reviewerId, deps.identity?.actor);
  const instance = createAgentGateway({ ...deps, artifactPolicy });
  return Object.freeze({ ...instance, deriveArtifact: artifactPolicy.derive });
}

// Explicit synthetic development factory; no external tool transport is accepted.
export function createTypedMockGateway({ capability, record, ...deps }) {
  if (Object.hasOwn(deps, 'upstream')) throw Error('External upstream rejected');
  const { policies, policy } = buildTypedMockPolicy(capability, deps.identity?.actor);
  const fixture = clone(record),
    actions = [];
  registered.add(policy);
  const instance = createAgentGateway({
    ...deps,
    policies,
    artifactPolicy: policy,
    upstream: async (req) => {
      let result;
      if (req.method === 'initialize')
        result = {
          protocolVersion: MCP_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'Fictional typed mock', version: '1' },
        };
      else if (req.method === 'notifications/initialized') return null;
      else if (req.method === 'tools/list')
        result = { tools: Object.values(policies).map((p) => p.definition) };
      else if (req.method === 'tools/call' && req.params.name === 'read_mock_record')
        result = {
          content: [{ type: 'text', text: 'Fictional typed source' }],
          structuredContent: clone(fixture),
        };
      else if (req.method === 'tools/call' && req.params.name === 'record_mock_action') {
        actions.push(clone(req.params));
        result = {
          content: [{ type: 'text', text: 'Fictional mock action recorded; nothing sent' }],
        };
      } else throw Error('Unknown mock tool');
      return { jsonrpc: '2.0', id: req.id, result };
    },
  });
  return Object.freeze({
    ...instance,
    deriveArtifact: policy.derive,
    mockActions: () => clone(actions),
  });
}
