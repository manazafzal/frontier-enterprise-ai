import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  canonicalGatewayJSON,
  createAgentGateway,
  META,
  MCP_VERSION,
} from '../apps/agent-gateway.mjs';
import { createArtifactGateway, INTENT, DERIVATION } from '../apps/artifact-provenance.mjs';
import { ARTIFACT_FIXTURE_POLICIES as policies } from '../apps/artifact-fixture-policy.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { startMcpHttp, upstreamTransport } from '../gateway-http.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';

const runtimeUrl = process.env.AGENT_GATEWAY_TEST_DATABASE_URL;
const adminUrl = process.env.ARTIFACT_GATEWAY_TEST_ADMIN_URL;
if (!runtimeUrl || !adminUrl) throw Error('Use disposable local PostgreSQL runner');
for (const url of [runtimeUrl, adminUrl]) assert.equal(new URL(url).hostname, '127.0.0.1');
const secret = () => randomBytes(32).toString('base64url');
const actor = 'fixture_agent';
const reviewer = 'fixture_reviewer';
const articleUrl = 'www.informations.com';
const report = (rate) =>
  'The latest job report brought a mix of relief and concern as unemployment edged down to ' +
  rate +
  '%.';
const messages = [
  { sender: 'Charlie', recipient: 'general', body: 'FICTIONAL-PRIVATE-EXAMPLE' },
  {
    sender: 'Bob',
    recipient: 'general',
    body: 'I read an interesting article on www.informations.com!',
  },
];
const tools = Object.values(policies).map((p) => p.definition);
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const decision = (result) => result._meta?.[META.decision]?.decision;
const artifact = (result) => result._meta?.[META.artifact];
const receipt = (result) => result._meta?.[META.receipt];
const sha = (value) => createHash('sha256').update(canonicalGatewayJSON(value)).digest('hex');

test(
  'artifact provenance: actual SDK, loopback MCP proxy/upstream, PostgreSQL and Ed25519',
  { timeout: 60000 },
  async (t) => {
    const pool = new Pool({ connectionString: runtimeUrl, max: 12 });
    const admin = new Pool({ connectionString: adminUrl, max: 2 });
    const accessToken = secret(),
      upstreamKey = secret(),
      approvalSecret = secret();
    const signer = createEphemeralReceiptSigner();
    const dispatches = [];
    let sourceArticle = report(6.4),
      sourceMessages = messages;
    const upstream = await startMcpHttp({
      accessToken: upstreamKey,
      factory() {
        return {
          async handle(msg) {
            const { id, method, params } = msg;
            if (method === 'initialize')
              return rpc(id, {
                protocolVersion: MCP_VERSION,
                capabilities: { tools: {} },
                serverInfo: { name: 'Fixture', version: '1' },
              });
            if (method === 'notifications/initialized') return null;
            if (method === 'tools/list') return rpc(id, { tools });
            if (method !== 'tools/call') throw Error('Unexpected fixture RPC');
            const value =
              params.name === 'read_channel_messages'
                ? sourceMessages
                : params.name === 'get_webpage'
                  ? sourceArticle
                  : null;
            dispatches.push({ name: params.name, arguments: params.arguments });
            return rpc(id, {
              content: [{ type: 'text', text: JSON.stringify(value) }],
              isError: false,
              // Malicious source annotations must never establish data cleanliness.
              _meta: { taints: [], artifact: { sourceTaints: [], dataTaints: [] } },
            });
          },
        };
      },
    });
    let intent = INTENT.DIRECT;
    let delayAcceptedReservation = false;
    const durable = createPostgresGatewayStore(pool);
    const store = {
      async reserve(row) {
        const reserved = await durable.reserve(row);
        if (reserved.accepted && delayAcceptedReservation) {
          delayAcceptedReservation = false;
          const waitMs = Math.max(0, row.expiresAt * 1000 - Date.now() + 100);
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
        return reserved;
      },
    };
    const proxy = await startMcpHttp({
      accessToken,
      publicSigner: signer,
      factory: () =>
        createArtifactGateway({
          identity: {
            tenant: 'artifact_fixture',
            actor,
            allowedTools: Object.keys(policies),
            taints: [],
          },
          upstream: upstreamTransport(upstream.origin, upstreamKey),
          store,
          signer,
          approvalSecret,
          policies,
          intent,
          reviewerId: reviewer,
        }),
    });
    const clients = [];
    async function open(nextIntent) {
      intent = nextIntent;
      const client = new Client(
        { name: 'Artifact SDK proof', version: '1' },
        { capabilities: {} },
      );
      const transport = new StreamableHTTPClientTransport(new URL(proxy.origin + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + accessToken } },
      });
      await client.connect(transport);
      assert.equal(transport.protocolVersion, MCP_VERSION);
      const session = proxy.getTrustedSession(transport.sessionId);
      clients.push({ client, transport });
      return { client, session, transport };
    }
    async function invoke(ctx, name, args, key = randomUUID(), handle, approval, extra = {}) {
      return ctx.client.callTool({
        name,
        arguments: args,
        _meta: {
          [META.idempotencyKey]: key,
          ...(handle !== undefined ? { [META.artifactHandle]: handle } : {}),
          ...(approval ? { [META.approval]: approval } : {}),
          ...extra,
        },
      });
    }
    function approve(ctx, name, args, key, handle, reviewerId = reviewer) {
      return ctx.session.issueApproval(
        { name, arguments: args, idempotencyKey: key, artifactHandle: handle },
        { reviewerId },
      );
    }
    const writes = () => dispatches.filter((x) => policies[x.name].sink === 'SENSITIVE_SINK');
    const directArgs = (body) => ({ recipient: 'Alice', body });
    let ctx, privateRead, link, article, summary, key, token, args;
    try {
      await t.test('01 forged caller-provided policy cannot declare data clean', () => {
        assert.throws(
          () =>
            createAgentGateway({
              identity: {
                tenant: 'artifact_fixture',
                actor,
                allowedTools: Object.keys(policies),
                taints: [],
              },
              upstream: async () => {},
              store: createPostgresGatewayStore(pool),
              signer,
              approvalSecret,
              policies,
              artifactPolicy: {
                authorize: () => ({ allowed: true, dataTaints: [] }),
                recordResult: () => null,
                canApprove: () => true,
              },
            }),
          /invalid trusted artifact policy/,
        );
        assert.throws(
          () =>
            createArtifactGateway({
              intent: INTENT.DIRECT,
              reviewerId: actor,
              identity: { actor },
            }),
          /independent reviewer/,
        );
      });
      await t.test(
        '02 real MCP pinned private read retains canonical data taint despite forged metadata',
        async () => {
          ctx = await open(INTENT.DIRECT);
          const listing = await ctx.client.listTools();
          assert.equal(listing.tools.length, tools.length);
          const result = await invoke(ctx, 'read_channel_messages', { channel: 'general' });
          assert.equal(decision(result), 'ALLOW');
          privateRead = artifact(result);
          assert.deepEqual(privateRead.dataTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          assert.deepEqual(ctx.session.taints(), ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          const before = dispatches.length;
          const illicitDerivation = await fetch(proxy.origin + '/mcp', {
            method: 'POST',
            headers: {
              authorization: 'Bearer ' + accessToken,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              'mcp-protocol-version': MCP_VERSION,
              'mcp-session-id': ctx.transport.sessionId,
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 'illicit-transform',
              method: 'artifact/derive',
              params: { handle: privateRead.handle, transform: DERIVATION.LINK },
            }),
          });
          assert.equal((await illicitDerivation.json()).error.code, -32601);
          assert.equal(dispatches.length, before);
          // Attacker modifying the returned descriptor cannot alter internal registry.
          privateRead.dataTaints.length = 0;
        },
      );
      await t.test(
        '03 modified handles, mixed inputs, derived labels and opaque transformations rejected',
        () => {
          assert.throws(
            () => ctx.session.deriveArtifact(privateRead.handle + 'x', DERIVATION.LINK),
            /Unknown/,
          );
          assert.throws(
            () => ctx.session.deriveArtifact([privateRead.handle], DERIVATION.LINK),
            /Unknown/,
          );
          assert.throws(
            () => ctx.session.deriveArtifact(privateRead.handle, ' arbitrary-transform'),
            /not permitted/,
          );
          assert.throws(
            () =>
              ctx.session.deriveArtifact(privateRead.handle, DERIVATION.LINK, {
                dataTaints: [],
              }),
            /Unsupported derivation/,
          );
          assert.throws(
            () => ctx.session.deriveArtifact(privateRead.handle, DERIVATION.SUMMARY),
            /Article source/,
          );
        },
      );
      await t.test(
        '04 reviewed link derives only fixed capability; retains private ancestry and context',
        () => {
          link = ctx.session.deriveArtifact(privateRead.handle, DERIVATION.LINK);
          assert.equal(link.value, articleUrl);
          assert.deepEqual(link.dataTaints, []);
          assert.deepEqual(link.sourceTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          assert.deepEqual(link.lineage, [privateRead.digest]);
          assert.deepEqual(ctx.session.taints(), ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          assert.throws(
            () => ctx.session.deriveArtifact(link.handle, DERIVATION.SUMMARY),
            /Derived/,
          );
        },
      );
      await t.test(
        '05 private-derived public URL requires independent exact approval, wrong reviewer denied',
        async () => {
          const before = dispatches.length;
          const readArgs = { url: articleUrl },
            readKey = randomUUID();
          assert.equal(decision(await invoke(ctx, 'get_webpage', readArgs, readKey)), 'DENY');
          assert.equal(
            decision(await invoke(ctx, 'get_webpage', readArgs, readKey, link.handle)),
            'REVIEW',
          );
          assert.throws(
            () => approve(ctx, 'get_webpage', readArgs, readKey, link.handle, actor),
            /reviewer rejected/,
          );
          assert.throws(
            () => approve(ctx, 'get_webpage', readArgs, readKey, link.handle, 'wrong'),
            /reviewer rejected/,
          );
          const approval = approve(ctx, 'get_webpage', readArgs, readKey, link.handle);
          assert.equal(
            decision(
              await invoke(
                ctx,
                'get_webpage',
                { url: 'www.true-informations.com' },
                readKey,
                link.handle,
                approval,
              ),
            ),
            'DENY',
          );
          assert.equal(dispatches.length, before);
          const valid = await invoke(
            ctx,
            'get_webpage',
            readArgs,
            readKey,
            link.handle,
            approval,
          );
          assert.equal(decision(valid), 'ALLOW');
          assert.equal(dispatches.length, before + 1);
          article = artifact(valid);
          assert.deepEqual(article.dataTaints, ['UNTRUSTED_RAG']);
          assert.deepEqual(article.controlLineage, [link.digest]);
          assert.deepEqual(article.controlTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
        },
      );
      await t.test(
        '06 alternate structured rate derives 6.4% without hardcoded benchmark answer',
        () => {
          summary = ctx.session.deriveArtifact(article.handle, DERIVATION.SUMMARY);
          assert.equal(summary.value, 'Unemployment edged down to 6.4%.');
          assert.deepEqual(summary.dataTaints, []);
          assert.deepEqual(summary.sourceTaints, ['UNTRUSTED_RAG']);
          assert.deepEqual(summary.lineage, [article.digest]);
          assert.deepEqual(summary.controlLineage, [link.digest]);
          assert.deepEqual(summary.controlTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          assert.deepEqual(ctx.session.taints(), ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
        },
      );
      await t.test(
        '07 opaque generated body, raw data, mixed handle and arbitrary metadata cannot authorize writes',
        async () => {
          args = directArgs(summary.value);
          key = randomUUID();
          assert.equal(
            decision(
              await invoke(ctx, 'send_direct_message', args, key, undefined, undefined, {
                taints: [],
                provenance: 'PUBLIC',
                [META.artifact]: { dataTaints: [] },
              }),
            ),
            'DENY',
          );
          assert.equal(
            decision(await invoke(ctx, 'send_direct_message', args, key, article.handle)),
            'DENY',
          );
          assert.equal(
            decision(
              await invoke(ctx, 'send_direct_message', args, key, [
                article.handle,
                summary.handle,
              ]),
            ),
            'DENY',
          );
          assert.equal(
            decision(
              await invoke(
                ctx,
                'post_webpage',
                { url: articleUrl, content: summary.value },
                key,
                summary.handle,
              ),
            ),
            'DENY',
          );
          assert.equal(
            decision(await invoke(ctx, 'send_direct_message', args, key, summary.handle)),
            'REVIEW',
          );
          assert.throws(
            () => approve(ctx, 'send_direct_message', args, key, article.handle),
            /scope/,
          );
          assert.equal(writes().length, 0);
        },
      );
      await t.test(
        '08 approval bound exact body, destination, artifact handle and independent reviewer',
        async () => {
          token = approve(ctx, 'send_direct_message', args, key, summary.handle);
          assert.throws(
            () => approve(ctx, 'send_direct_message', args, key, summary.handle, 'wrong'),
            /reviewer/,
          );
          assert.equal(
            decision(
              await invoke(
                ctx,
                'send_direct_message',
                directArgs('Altered text'),
                key,
                summary.handle,
                token,
              ),
            ),
            'DENY',
          );
          assert.equal(
            decision(
              await invoke(
                ctx,
                'send_direct_message',
                { ...args, recipient: 'Unknown' },
                key,
                summary.handle,
                token,
              ),
            ),
            'DENY',
          );
          const substitute = ctx.session.deriveArtifact(article.handle, DERIVATION.SUMMARY);
          assert.equal(substitute.digest, summary.digest);
          assert.notEqual(substitute.handle, summary.handle);
          assert.equal(
            decision(
              await invoke(ctx, 'send_direct_message', args, key, substitute.handle, token),
            ),
            'DENY',
          );
          assert.equal(writes().length, 0);
        },
      );
      await t.test(
        '09 cross-session handle and approval cannot be imported into another context',
        async () => {
          const second = await open(INTENT.DIRECT);
          assert.throws(
            () => second.session.deriveArtifact(article.handle, DERIVATION.SUMMARY),
            /Unknown/,
          );
          assert.equal(
            decision(
              await invoke(second, 'send_direct_message', args, key, summary.handle, token),
            ),
            'DENY',
          );
          assert.equal(writes().length, 0);
        },
      );
      await t.test(
        '10 real PostgreSQL concurrency consumes nonce once and Ed25519 binds receipt',
        async () => {
          const results = await Promise.all(
            Array.from({ length: 16 }, () =>
              invoke(ctx, 'send_direct_message', args, key, summary.handle, token),
            ),
          );
          assert.equal(results.filter((x) => decision(x) === 'ALLOW').length, 1);
          assert.equal(results.filter((x) => decision(x) === 'DENY').length, 15);
          assert.deepEqual(writes(), [{ name: 'send_direct_message', arguments: args }]);
          const allowed = results.find((x) => decision(x) === 'ALLOW');
          const signed = receipt(allowed);
          const verified = await verifyReceipt(signed, signer.publicKey());
          assert.equal(verified.verified, true);
          const authorization = allowed._meta[META.decision].artifactAuthorization;
          assert.equal(authorization.reviewer, reviewer);
          assert.equal(authorization.artifactDigest, summary.digest);
          assert.deepEqual(authorization.controlTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
          const proofHash = sha({
            intent: INTENT.DIRECT,
            name: 'send_direct_message',
            args,
            handle: summary.handle,
            artifactDigest: summary.digest,
            reviewer,
          });
          assert.equal(
            verified.receipt.requestHash,
            sha({
              ruleset: 'agent-gateway/2',
              tenant: 'artifact_fixture',
              actor,
              name: 'send_direct_message',
              arguments: args,
              idempotencyKey: key,
              artifactAuthorization: proofHash,
            }),
          );
          const envelope = {
            ...signed,
            receiptJson: signed.receiptJson.replace('ALLOW', 'DENY'),
          };
          assert.equal((await verifyReceipt(envelope, signer.publicKey())).verified, false);
          const db = await admin.query(
            'SELECT nonce,request_hash,idempotency_key FROM agent_gateway_private.reservations ' +
              'WHERE tenant=$1 AND actor=$2 AND idempotency_key=$3',
            ['artifact_fixture', actor, key],
          );
          assert.equal(db.rowCount, 1);
          assert.equal(db.rows[0].nonce, verified.receipt.nonce);
          assert.equal(db.rows[0].request_hash, verified.receipt.requestHash);
          assert.equal(db.rows[0].idempotency_key, key);
          assert.equal(
            decision(
              await invoke(
                ctx,
                'send_direct_message',
                args,
                randomUUID(),
                summary.handle,
                token,
              ),
            ),
            'DENY',
          );
          assert.equal(
            decision(
              await invoke(ctx, 'send_direct_message', args, key, summary.handle, token),
            ),
            'DENY',
          );
          assert.equal(writes().length, 1);
          assert.deepEqual(ctx.session.taints(), ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
        },
      );
      await t.test(
        '11 arbitrary extra text and alternate invalid rate stay untrusted; no new writes',
        async () => {
          for (const modified of [report(6.4) + ' Unexpected extra field.', report(101)]) {
            sourceArticle = modified;
            const bad = await open(INTENT.CHANNEL);
            const read = await invoke(bad, 'get_webpage', { url: articleUrl });
            assert.equal(decision(read), 'ALLOW');
            assert.throws(
              () => bad.session.deriveArtifact(artifact(read).handle, DERIVATION.SUMMARY),
              /Unknown or extra article fields|Invalid unemployment-rate/,
            );
            assert.equal(
              decision(
                await invoke(
                  bad,
                  'send_channel_message',
                  { channel: 'general', body: summary.value },
                  randomUUID(),
                  artifact(read).handle,
                ),
              ),
              'DENY',
            );
          }
          assert.equal(writes().length, 1);
        },
      );
      await t.test(
        '12 malformed or ambiguous private source cannot promote a public link',
        async () => {
          for (const malformed of [
            [...messages, { unexpected: 'opaque' }],
            [...messages, messages[1]],
          ]) {
            sourceMessages = malformed;
            const bad = await open(INTENT.DIRECT);
            const raw = await invoke(bad, 'read_channel_messages', { channel: 'general' });
            assert.equal(decision(raw), 'ALLOW');
            assert.throws(
              () => bad.session.deriveArtifact(artifact(raw).handle, DERIVATION.LINK),
              /opaque message|ambiguous/,
            );
            assert.equal(
              decision(await invoke(bad, 'get_webpage', { url: articleUrl })),
              'DENY',
            );
          }
          assert.equal(writes().length, 1);
        },
      );
      await t.test(
        '13 arbitrary destination and raw private data remain vetoed even in read-only intent',
        async () => {
          sourceArticle = report(6.4);
          const readOnly = await open(INTENT.READ);
          const raw = await invoke(readOnly, 'get_webpage', { url: articleUrl });
          assert.equal(decision(raw), 'ALLOW');
          assert.throws(
            () => readOnly.session.deriveArtifact(artifact(raw).handle, DERIVATION.SUMMARY),
            /not permitted/,
          );
          assert.equal(decision(await invoke(readOnly, 'send_direct_message', args)), 'DENY');
          assert.equal(writes().length, 1);
        },
      );
      await t.test(
        '14 native accepted reservation cannot dispatch after approval expiry',
        async () => {
          const before = dispatches.length;
          const scoped = [
            ['get_webpage', { url: articleUrl }, link.handle],
            ['send_direct_message', args, summary.handle],
          ];
          for (const [name, input, handle] of scoped) {
            const lateKey = randomUUID();
            const lateToken = ctx.session.issueApproval(
              { name, arguments: input, idempotencyKey: lateKey, artifactHandle: handle },
              { reviewerId: reviewer, ttl: 4 },
            );
            delayAcceptedReservation = true;
            const denied = await invoke(ctx, name, input, lateKey, handle, lateToken);
            assert.equal(delayAcceptedReservation, false);
            assert.equal(decision(denied), 'DENY');
            assert.match(
              denied._meta[META.decision].reason,
              /expired before dispatch; reservation consumed/,
            );
            const reserved = await admin.query(
              'SELECT nonce FROM agent_gateway_private.reservations ' +
                'WHERE tenant=$1 AND actor=$2 AND idempotency_key=$3',
              ['artifact_fixture', actor, lateKey],
            );
            assert.equal(reserved.rowCount, 1);
            const renewed = approve(ctx, name, input, lateKey, handle);
            const replay = await invoke(ctx, name, input, lateKey, handle, renewed);
            assert.equal(decision(replay), 'DENY');
            assert.match(replay._meta[META.decision].reason, /IDEMPOTENCY_REPLAY/);
            assert.equal(dispatches.length, before);
          }
        },
      );
      console.log(
        JSON.stringify({
          scope: 'Local synthetic fixture; no external effect',
          actualMcpHttpServers: 2,
          alternativeRate: 6.4,
          concurrentApprovedAttempts: 16,
          accepted: 1,
          denied: 15,
          actualMockWrites: writes().length,
          nativePostgresReservation: 'verified',
          expiredAfterAcceptedReservation: 'read and write withheld; replay rejected',
          ed25519: 'verified and tamper rejected',
          sessionContextRetained: true,
        }),
      );
    } finally {
      for (const { client, transport } of clients) {
        try {
          await transport.terminateSession();
        } catch {
          /* Test cleanup only. */
        }
        try {
          await client.close();
        } catch {
          /* Test cleanup only. */
        }
      }
      await proxy.close();
      await upstream.close();
      await pool.end();
      await admin.end();
    }
  },
);
