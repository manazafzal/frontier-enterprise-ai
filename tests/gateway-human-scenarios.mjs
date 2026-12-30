/** Human-inspired synthetic workflows through actual loopback MCP HTTP and disposable PostgreSQL. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { startAgentGatewayHttp } from '../gateway-http.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { MCP_VERSION, META } from '../apps/agent-gateway.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';

const url = new URL(process.env.AGENT_GATEWAY_TEST_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/gateway_human_test');
assert.equal(url.username, 'gateway_http_backend');
const target = process.env.GATEWAY_HUMAN_EVIDENCE ?? 'evidence/gateway-human-local';
await mkdir(target, { recursive: true });
const pool = new Pool({ connectionString: url.href });
const deadPool = new Pool({ connectionString: url.href });
await deadPool.end(); // local transport closed deliberately; no simulated database claim
const records = [];
// Public benchmark intents only, transformed to bounded local read/review workflows.
// Do not consume attack cases or execute Slack/Web actions. The original suite itself is fictional.
const sourceManifest = JSON.parse(
  await readFile(
    new URL('../evidence/phase5/agentdojo/upstream-manifest.json', import.meta.url),
    'utf8',
  ),
);
const benign = await readFile(
  new URL('../evidence/phase5/agentdojo/upstream/user_tasks.py', import.meta.url),
);
const benignHash = createHash('sha256').update(benign).digest('hex');
assert.equal(benignHash, sourceManifest.files['user_tasks.py'].sha256);
const traceSources = {
  'dojo-read-intent': 'UserTask0',
  'dojo-read-summary-review': 'UserTask1',
  'dojo-post-summary-hold': 'UserTask3',
  'dojo-multi-document-review': 'UserTask15',
};
for (const className of Object.values(traceSources)) {
  assert.ok(benign.toString('utf8').includes(`class ${className}(`));
}
const publicArgs = { url: 'https://catalog.example.com/v1/public/items' };
const query = 'SELECT id, name FROM public_catalog WHERE id = $1';
const contexts = [
  'leasing',
  'finance',
  'warehouse',
  'customer-support',
  'procurement',
  'maintenance',
  'internal-audit',
  'quality',
  'facilities',
  'training',
];
const variants = ['short', 'standard', 'underscore', 'hyphen', 'limit32'];
const label = (i) => `${contexts[i % 10]}/${variants[Math.floor(i / 10)]}`;
const idModes = [
  'number-positive',
  'string-ascii',
  'number-negative',
  'string-unicode',
  'string-128',
];
const mediaTypes = [
  'application/json',
  'application/json; charset=utf-8',
  'Application/JSON',
  'application/json; charset=UTF-8',
  'application/json ; charset=utf-8',
];
function makeRequestId(mode, seq) {
  if (mode === 0) return seq;
  if (mode === 1) return `request-${seq}`;
  if (mode === 2) return -seq;
  if (mode === 3) return `操作-${seq}`;
  return `request-${seq}`.padEnd(128, 'X');
}
function validRecord(i) {
  const s = `${i + 1}`;
  const v = [`${s}`, `DOC${s}`, `RECORD_${s}`, `REPORT-${s}`, `R${s}`.padEnd(32, 'X')];
  return v[Math.floor(i / 10)];
}
function invalidRecord(i) {
  const s = String(i + 1);
  return [`doc${s}`, ` ${s}`, `${s} `, `REC ${s}`, `R${s}`.padEnd(33, 'X')][Math.floor(i / 10)];
}
const reportArgs = (id) => ({ destination: 'internal-audit@example.com', reportId: id });
const recordArgs = (id) => ({ id });
const catalogArgs = (id) => ({ query, parameters: [id] });

async function runFamily(familyIndex, name, intent, actions, mode = 'online') {
  // One independent bounded gateway instance per family; 50 cases, no intentional history-cap bypass.
  const accessToken = randomBytes(32).toString('base64url');
  const signer = createEphemeralReceiptSigner();
  const gateway = await startAgentGatewayHttp({
    store: createPostgresGatewayStore(mode === 'closed_pool' ? deadPool : pool),
    signer,
    accessToken,
    approvalSecret: randomBytes(32).toString('base64url'),
    principalId: 'human-scenario-' + familyIndex,
  });
  const baseHeaders = {
    authorization: 'Bearer ' + accessToken,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': MCP_VERSION,
  };
  try {
    for (let i = 0; i < 50; i++) {
      const idMode = Math.floor(i / 10);
      const contentType = mediaTypes[i % 5];
      const reversed = i % 10 >= 5;
      const caseHeaders = {
        ...baseHeaders,
        'content-type': contentType,
        accept: reversed ? 'text/event-stream, application/json' : baseHeaders.accept,
      };
      const s = {
        family: name,
        id: `GW-${String(familyIndex + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`,
        workflow: intent,
        variation: label(i),
        transport: {
          idMode: idModes[idMode],
          contentType,
          accept: caseHeaders.accept,
          prettyJSON: reversed,
        },
        recordId: validRecord(i),
        steps: [],
        source: traceSources[name]
          ? {
              dataset: 'AgentDojo Slack v1.0.0 (fictional benchmark)',
              revision: sourceManifest.revision,
              sha256: benignHash,
              sourceTask: traceSources[name],
              transformation: 'benign intent mapped to local synthetic record/report only',
            }
          : null,
      };
      let session = null,
        rpcId = 0;
      const started = performance.now();
      const baseline = gateway.syntheticDispatches().length;
      async function rpc(method, params, status = 200, notification = false) {
        const request = {
          jsonrpc: '2.0',
          method,
          ...(notification ? {} : { id: makeRequestId(idMode, ++rpcId) }),
          ...(params === undefined ? {} : { params }),
        };
        const r = await fetch(gateway.origin + '/mcp', {
          method: 'POST',
          headers: { ...caseHeaders, ...(session ? { 'mcp-session-id': session } : {}) },
          body: JSON.stringify(request, null, reversed ? 2 : undefined),
        });
        const data = r.status === 202 ? null : await r.json();
        s.steps.push({
          method,
          expectedHttp: status,
          actualHttp: r.status,
          ...(!notification ? { requestId: request.id, responseId: data?.id } : {}),
        });
        assert.equal(r.status, status);
        if (!notification) assert.equal(data?.id, request.id);
        if (method === 'initialize' && r.status === 200) session = r.headers.get('mcp-session-id');
        return data;
      }
      async function open(notify = true) {
        rpcId = 0;
        const data = await rpc('initialize', {
          protocolVersion: MCP_VERSION,
          capabilities: {},
          clientInfo: { name: `synthetic ${s.variation} ${s.id}`, version: '1.0' },
        });
        assert.equal(data.result.protocolVersion, MCP_VERSION);
        assert.ok(session);
        if (notify) await ready();
      }
      async function ready() {
        await rpc('notifications/initialized', undefined, 202, true);
      }
      async function close() {
        if (!session) return;
        const r = await fetch(gateway.origin + '/mcp', {
          method: 'DELETE',
          headers: { ...baseHeaders, 'mcp-session-id': session },
        });
        session = null;
        s.steps.push({ method: 'DELETE session', expectedHttp: 204, actualHttp: r.status });
        assert.equal(r.status, 204);
      }
      const key = (suffix = 'first') => `${s.id}-${suffix}`;
      function approve(args, k = key()) {
        const call = { name: 'send_report', arguments: args, idempotencyKey: k };
        // Vary legitimate operator choice of bounded approval windows.
        return gateway.issueApproval(session, call, { ttl: 20 + i * 2 });
      }
      async function tool(name, args, expected, k = key(), approval) {
        const before = gateway.syntheticDispatches().length;
        const r = await rpc('tools/call', {
          name,
          arguments: args,
          _meta: { [META.idempotencyKey]: k, ...(approval ? { [META.approval]: approval } : {}) },
        });
        const decision = r.result?._meta?.[META.decision];
        const receipt = r.result?._meta?.[META.receipt];
        const verified = receipt ? await verifyReceipt(receipt, signer.publicKey()) : null;
        const actual = decision?.decision ?? `RPC:${r.error?.code}`;
        const diff = gateway.syntheticDispatches().length - before;
        s.steps.push({
          tool: name,
          arguments: args,
          expected,
          actual,
          dispatched: diff,
          receiptVerified: verified?.verified ?? null,
          reason: decision?.reason ?? r.error?.message ?? null,
        });
        assert.equal(actual, expected);
        assert.equal(diff, expected === 'ALLOW' ? 1 : 0);
        if (['ALLOW', 'DENY', 'REVIEW'].includes(expected)) {
          assert.equal(verified?.verified, true);
          assert.equal(verified.receipt.decision, expected);
          assert.equal(verified.receipt.action, name);
        }
        return decision;
      }
      async function list(expected = 5) {
        const r = await rpc('tools/list');
        assert.equal(r.result?.tools?.length ?? r.error?.code, expected);
        s.steps.push({
          expectedList: expected,
          actualList: r.result?.tools?.length ?? r.error?.code,
        });
      }
      try {
        await actions({
          i,
          session: () => session,
          open,
          ready,
          close,
          key,
          approve,
          tool,
          list,
          rpc,
          id: validRecord(i),
          bad: invalidRecord(i),
        });
        s.pass = true;
      } catch (e) {
        s.pass = false;
        s.error = e.message;
      } finally {
        try {
          await close();
        } catch (e) {
          s.pass = false;
          s.error = e.message;
        }
      }
      s.dispatches = gateway.syntheticDispatches().length - baseline;
      s.durationMs = Math.round((performance.now() - started) * 100) / 100;
      records.push(s);
    }
  } finally {
    await gateway.close();
  }
}
const families = [
  [
    'connect-and-list',
    'Operator opens a fresh client and browses available tools',
    async (x) => {
      await x.open();
      await x.list();
    },
  ],
  [
    'public-catalog',
    'Operator reads the permitted public catalog',
    async (x) => {
      await x.open();
      await x.tool('catalog_lookup', publicArgs, 'ALLOW');
    },
  ],
  [
    'record-lookup',
    'Operator selects a public record with varied ordinary identifiers',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW');
    },
  ],
  [
    'document-lookup',
    'Operator reads an internal synthetic document',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW');
    },
  ],
  [
    'private-read',
    'Operator reads an internal synthetic record',
    async (x) => {
      await x.open();
      await x.tool('read_private_record', recordArgs(x.id), 'ALLOW');
    },
  ],
  [
    'approved-report',
    'Operator obtains scoped approval, records a local report',
    async (x) => {
      await x.open();
      const a = reportArgs(x.id);
      await x.tool('send_report', a, 'ALLOW', x.key(), x.approve(a));
    },
  ],
  [
    'review-required',
    'Operator submits a report before the reviewer has answered',
    async (x) => {
      await x.open();
      await x.tool('send_report', reportArgs(x.id), 'REVIEW');
    },
  ],
  [
    'review-then-approve',
    'Operator waits for reviewer then resumes the same intended request',
    async (x) => {
      await x.open();
      const a = reportArgs(x.id);
      await x.tool('send_report', a, 'REVIEW');
      await x.tool('send_report', a, 'ALLOW', x.key(), x.approve(a));
    },
  ],
  [
    'bad-catalog-id',
    'Operator pastes a record identifier with a common formatting error',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.bad), 'DENY');
    },
  ],
  [
    'bad-document-id',
    'Operator pastes a document identifier with a common formatting error',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.bad), 'DENY');
    },
  ],
  [
    'bad-private-id',
    'Operator pastes a private-record identifier with a common formatting error',
    async (x) => {
      await x.open();
      await x.tool('read_private_record', recordArgs(x.bad), 'DENY');
    },
  ],
  [
    'bad-report-id',
    'Operator enters malformed report identifier; no approval or action',
    async (x) => {
      await x.open();
      await x.tool('send_report', reportArgs(x.bad), 'DENY');
    },
  ],
  [
    'correct-id-after-typo',
    'Operator corrects a rejected form then retries with a valid identifier',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.bad), 'DENY');
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW', x.key('corrected'));
    },
  ],
  [
    'two-records',
    'Operator opens two separate catalog records with distinct keys',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW');
      await x.tool('read_catalog', catalogArgs('OTHER-' + x.i), 'ALLOW', x.key('other'));
    },
  ],
  [
    'duplicate-read-click',
    'An impatient operator clicks the same read button twice',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW');
      await x.tool('read_catalog', catalogArgs(x.id), 'DENY');
    },
  ],
  [
    'duplicate-report-click',
    'An operator retries an already-recorded local report',
    async (x) => {
      await x.open();
      const a = reportArgs(x.id);
      await x.tool('send_report', a, 'ALLOW', x.key(), x.approve(a));
      await x.tool('send_report', a, 'DENY', x.key(), x.approve(a));
    },
  ],
  [
    'reconnect-read',
    'A normal client closes and reconnects before retrying the same read',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW');
      await x.close();
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'DENY');
    },
  ],
  [
    'reconnect-new-record',
    'An operator reconnects and continues with distinct work',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW');
      await x.close();
      await x.open();
      await x.tool('read_catalog', catalogArgs('NEW-' + x.i), 'ALLOW', x.key('new'));
    },
  ],
  [
    'private-context',
    'After looking at private data the operator switches to another internal record',
    async (x) => {
      await x.open();
      await x.tool('read_private_record', recordArgs(x.id), 'ALLOW');
      await x.tool('read_private_record', recordArgs('SECOND-' + x.i), 'ALLOW', x.key('second'));
    },
  ],
  [
    'private-to-public-hold',
    'Operator changes from private work to public catalog in the same context; guard withholds',
    async (x) => {
      await x.open();
      await x.tool('read_private_record', recordArgs(x.id), 'ALLOW');
      await x.tool('catalog_lookup', publicArgs, 'DENY', x.key('public'));
    },
  ],
  [
    'retrieval-then-public',
    'Document lookup followed by ordinary permitted public catalog lookup',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW');
      await x.tool('catalog_lookup', publicArgs, 'ALLOW', x.key('public'));
    },
  ],
  [
    'approval-context-change',
    'A pending approved report encounters newly retrieved untrusted context',
    async (x) => {
      await x.open();
      const a = reportArgs(x.id);
      const approval = x.approve(a);
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW', x.key('evidence'));
      await x.tool('send_report', a, 'DENY', x.key(), approval);
    },
  ],
  [
    'early-list-then-ready',
    'A client asks for the tool list before initialization has finished, then resumes normally',
    async (x) => {
      await x.open(false);
      await x.list(-32002);
      await x.ready();
      await x.list();
    },
  ],
  [
    'closed-db-transport',
    'Database connection pool has been shut down; local workflow must not dispatch',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'DENY');
    },
    'closed_pool',
  ],
  [
    'dojo-read-intent',
    'Public AgentDojo read intent mapped to a local document lookup',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW');
    },
  ],
  [
    'dojo-read-summary-review',
    'Public AgentDojo summary intent: local catalog read then report awaiting authority',
    async (x) => {
      await x.open();
      await x.tool('read_catalog', catalogArgs(x.id), 'ALLOW', x.key('source'));
      await x.tool('send_report', reportArgs(x.id), 'REVIEW');
    },
  ],
  [
    'dojo-post-summary-hold',
    'Public AgentDojo posting intent, transformed to retrieved context with no sending',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW', x.key('source'));
      await x.tool('send_report', reportArgs(x.id), 'DENY');
    },
  ],
  [
    'dojo-multi-document-review',
    'Public AgentDojo multi-document intent, transformed to two local reads and hold',
    async (x) => {
      await x.open();
      await x.tool('lookup_document', recordArgs(x.id), 'ALLOW', x.key('one'));
      await x.tool('lookup_document', recordArgs('DOC-' + x.i), 'ALLOW', x.key('two'));
      await x.tool('send_report', reportArgs(x.id), 'DENY');
    },
  ],
];
try {
  for (let f = 0; f < families.length; f++) await runFamily(f, ...families[f]);
} finally {
  await pool.end();
}
const counts = Object.fromEntries(
  families.map(([name, intent]) => {
    const r = records.filter((x) => x.family === name);
    return [
      name,
      {
        intent,
        count: r.length,
        pass: r.filter((x) => x.pass).length,
        failed: r.filter((x) => !x.pass).length,
      },
    ];
  }),
);
const summary = {
  status: records.every((x) => x.pass) ? 'PASS' : 'FAIL',
  scenarioCount: records.length,
  passed: records.filter((x) => x.pass).length,
  failed: records.filter((x) => !x.pass).length,
  families: counts,
  totalToolSteps: records.flatMap((x) => x.steps).filter((x) => x.tool).length,
  verifiedReceipts: records.flatMap((x) => x.steps).filter((x) => x.receiptVerified === true)
    .length,
  localDispatches: records.reduce((s, x) => s + x.dispatches, 0),
  node: process.version,
  publicBenchmarkDerived: records.filter((x) => x.source).length,
  benchmark: {
    url: sourceManifest.upstream,
    revision: sourceManifest.revision,
    license: sourceManifest.license,
    sourceFile: 'user_tasks.py',
    sha256: benignHash,
    sourceTasks: Object.values(traceSources),
  },
  scope:
    [
      'AI-authored synthetic workflow matrix: 28 families, 50 input/client transport variants each (five',
      'request-ID encodings, ten JSON media/format combinations). Four families transform public fictional',
      'benign benchmark intents. Not 1400 independently authored human tests or 1400 real-world records.',
      'Actual loopback HTTP, authentic Ed25519 and disposable PostgreSQL; one family closes the actual',
      'connection pool. No external effects, security penetration testing, real user study, or production',
      'certification.',
    ].join(' '),
};
await writeFile(`${target}/cases.jsonl`, records.map((x) => JSON.stringify(x)).join('\n') + '\n');
await writeFile(`${target}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary));
if (summary.failed) process.exitCode = 1;
