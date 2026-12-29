// Synthetic development capabilities only. No external transport or arbitrary text transforms.
import { createHash, randomUUID } from 'node:crypto';
import { canonicalGatewayJSON } from './agent-gateway.mjs';
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const clone = (x) => JSON.parse(canonicalGatewayJSON(x));
const hash = (x) => createHash('sha256').update(canonicalGatewayJSON(x)).digest('hex');
const equal = (a, b) => canonicalGatewayJSON(a) === canonicalGatewayJSON(b);
const obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x, keys) =>
  obj(x) && Object.keys(x).length === keys.length && keys.every((k) => Object.hasOwn(x, k));
const schema = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const fixed = (value) => ({ type: 'string', const: value });
function field(f) {
  if (exact(f, ['type']) && f.type === 'boolean') return clone(f);
  if (
    exact(f, ['type', 'minimum', 'maximum']) &&
    f.type === 'integer' &&
    Number.isSafeInteger(f.minimum) &&
    Number.isSafeInteger(f.maximum) &&
    f.minimum <= f.maximum
  )
    return clone(f);
  if (
    exact(f, ['type', 'enum']) &&
    f.type === 'string' &&
    Array.isArray(f.enum) &&
    f.enum.length > 0 &&
    f.enum.length <= 32 &&
    new Set(f.enum).size === f.enum.length &&
    f.enum.every((x) => typeof x === 'string' && ID.test(x))
  )
    return clone(f);
  throw Error('Unsupported typed field');
}
export function buildTypedMockPolicy(config, actor) {
  if (
    !exact(config, [
      'capabilityId',
      'recordId',
      'destination',
      'reviewerId',
      'source',
      'fields',
      'projection',
    ])
  )
    throw Error('Unrecognized capability');
  const c = clone(config);
  if (
    ![c.capabilityId, c.recordId, c.destination, c.reviewerId].every(
      (x) => typeof x === 'string' && ID.test(x),
    ) ||
    c.reviewerId === actor ||
    !['RAG', 'PRIVATE_RAG'].includes(c.source) ||
    !obj(c.fields) ||
    !Array.isArray(c.projection)
  )
    throw Error('Independent reviewer and declared source required');
  const names = Object.keys(c.fields);
  if (
    !names.length ||
    names.length > 16 ||
    !names.every((n) => ID.test(n) && !['constructor', 'prototype'].includes(n)) ||
    !c.projection.length ||
    new Set(c.projection).size !== c.projection.length ||
    !c.projection.every((n) => names.includes(n))
  )
    throw Error('Unknown projection scope');
  const fields = Object.fromEntries(names.map((n) => [n, field(c.fields[n])]));
  const projected = Object.fromEntries(c.projection.map((n) => [n, fields[n]]));
  const def = (name, input, output) => ({
    name,
    description: 'Fictional typed tool only',
    inputSchema: schema(input),
    ...(output ? { outputSchema: schema(output) } : {}),
  });
  const policies = {
    read_mock_record: {
      definition: def('read_mock_record', { recordId: fixed(c.recordId) }, fields),
      source: c.source,
      sink: 'PRIVATE_READ',
    },
    record_mock_action: {
      definition: def('record_mock_action', {
        destination: fixed(c.destination),
        payload: schema(projected),
      }),
      source: 'PRIVATE',
      sink: 'SENSITIVE_SINK',
    },
  };
  const scope = hash(c),
    labels = c.source === 'RAG' ? ['UNTRUSTED_RAG'] : ['SENSITIVE_DATA', 'UNTRUSTED_RAG'];
  const artifacts = new Map();
  function mint(body) {
    if (artifacts.size >= 64) throw Error('Registry full');
    const handle = 'typed-' + randomUUID();
    if (artifacts.has(handle)) throw Error('Handle collision');
    const record = { ...clone(body), handle, digest: hash(body) };
    artifacts.set(handle, record);
    return clone(record);
  }
  function resolve(handle) {
    if (typeof handle !== 'string' || !artifacts.has(handle)) throw Error('Unknown artifact');
    const { handle: stored, digest, ...body } = artifacts.get(handle);
    if (stored !== handle || hash(body) !== digest) throw Error('Artifact integrity failure');
    return clone({ handle, digest, ...body });
  }
  function recordResult(name, args, source, result) {
    if (result.isError || name === 'record_mock_action') return null;
    if (
      name !== 'read_mock_record' ||
      source !== c.source ||
      !equal(args, { recordId: c.recordId }) ||
      !exact(result.structuredContent, names)
    )
      throw Error('Unexpected source');
    // The core has independently validated every pinned result field against schema.
    return mint({
      kind: 'RAW_TYPED',
      scope,
      value: result.structuredContent,
      sourceTaints: labels,
      dataTaints: labels,
      lineage: [],
      controlLineage: [],
      controlTaints: [],
    });
  }
  function derive(handle, transform) {
    if (arguments.length !== 2 || transform !== 'PROJECT_DECLARED_FIELDS')
      throw Error('Unknown transform');
    const raw = resolve(handle);
    if (raw.kind !== 'RAW_TYPED' || raw.scope !== scope) throw Error('Raw source required');
    return mint({
      kind: 'TYPED_PROJECTION',
      scope,
      value: Object.fromEntries(c.projection.map((n) => [n, raw.value[n]])),
      sourceTaints: labels,
      dataTaints: labels.filter((x) => x !== 'UNTRUSTED_RAG'),
      lineage: [raw.digest],
      controlLineage: [],
      controlTaints: [],
      transform,
    });
  }
  const deny = (reason) => ({ allowed: false, reason });
  function authorize(name, args, handle) {
    if (artifacts.size >= 64) return deny('Registry full');
    let record;
    if (name === 'read_mock_record') {
      if (handle !== undefined || !equal(args, { recordId: c.recordId }))
        return deny('Read scope rejected');
    } else if (name === 'record_mock_action') {
      try {
        record = resolve(handle);
      } catch {
        return deny('Artifact rejected');
      }
      if (
        record.kind !== 'TYPED_PROJECTION' ||
        record.scope !== scope ||
        !equal(args, { destination: c.destination, payload: record.value })
      )
        return deny('Exact typed proposal required');
    } else return deny('Unknown capability');
    const reviewer = record ? c.reviewerId : null;
    return {
      allowed: true,
      requiresApproval: !!record,
      dataTaints: record?.dataTaints ?? [],
      digest: hash({
        scope,
        name,
        args,
        handle: record?.handle ?? null,
        artifactDigest: record?.digest ?? null,
        reviewer,
      }),
      evidence: {
        scope,
        artifactDigest: record?.digest ?? null,
        dataTaints: record?.dataTaints ?? [],
        sourceTaints: record?.sourceTaints ?? [],
        controlLineage: [],
        controlTaints: [],
        derivation: record?.transform ?? null,
        reviewer,
      },
    };
  }
  return {
    policies,
    policy: Object.freeze({
      recordResult,
      derive,
      authorize,
      canApprove: (id) => id === c.reviewerId,
    }),
  };
}
