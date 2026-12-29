import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import {
  createTypedMockWorkflow,
  createPostgresMockWorkflowJournal,
  verifyWorkflowJournal,
} from '../apps/typed-workflow.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';
const url = process.env.AGENT_GATEWAY_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1') throw Error('Disposable local test only');
const identity = { tenant: 'workflow_development', actor: 'mock_operator', taints: [] };
const reviewerId = 'independent_review',
  signer = createEphemeralReceiptSigner(),
  secret = randomBytes(32).toString('base64url');
const scenarios = [
  {
    capabilityId: 'inventory',
    destination: 'warehouse-review',
    source: 'RAG',
    fields: {
      units: { type: 'integer', minimum: 0, maximum: 500 },
      inStock: { type: 'boolean' },
      area: { type: 'string', enum: ['east', 'north', 'west'] },
    },
    projection: ['units', 'inStock'],
    fixtures: [
      [
        { units: 17, inStock: true, area: 'east' },
        { units: 17, inStock: true },
      ],
      [
        { units: 0, inStock: false, area: 'north' },
        { units: 0, inStock: false },
      ],
      [
        { units: 500, inStock: true, area: 'west' },
        { units: 500, inStock: true },
      ],
    ],
  },
  {
    capabilityId: 'quality',
    destination: 'quality-review',
    source: 'PRIVATE_RAG',
    fields: {
      score: { type: 'integer', minimum: 0, maximum: 100 },
      status: { type: 'string', enum: ['pending', 'accepted', 'rejected'] },
      sample: { type: 'integer', minimum: 1, maximum: 1000 },
    },
    projection: ['score', 'status'],
    fixtures: [
      [
        { score: 91, status: 'accepted', sample: 48 },
        { score: 91, status: 'accepted' },
      ],
      [
        { score: 28, status: 'rejected', sample: 19 },
        { score: 28, status: 'rejected' },
      ],
      [
        { score: 55, status: 'pending', sample: 72 },
        { score: 55, status: 'pending' },
      ],
    ],
  },
  {
    capabilityId: 'maintenance',
    destination: 'internal-maintenance',
    source: 'RAG',
    fields: {
      days: { type: 'integer', minimum: 0, maximum: 366 },
      due: { type: 'boolean' },
      category: { type: 'string', enum: ['routine', 'inspection'] },
    },
    projection: ['days', 'due', 'category'],
    fixtures: [
      [
        { days: 0, due: true, category: 'inspection' },
        { days: 0, due: true, category: 'inspection' },
      ],
      [
        { days: 120, due: false, category: 'routine' },
        { days: 120, due: false, category: 'routine' },
      ],
      [
        { days: 366, due: false, category: 'inspection' },
        { days: 366, due: false, category: 'inspection' },
      ],
    ],
  },
];
test(
  'three controlled schemas × three independent fixtures, no model',
  { timeout: 60000 },
  async (t) => {
    const pool = new Pool({ connectionString: url, max: 4 }),
      journal = createPostgresMockWorkflowJournal(pool);
    const store = createPostgresGatewayStore(pool),
      outputs = [];
    function cap(s, index) {
      const { fixtures: _, ...rest } = s;
      return { ...rest, recordId: 'FIXTURE-' + index, reviewerId };
    }
    const create = (c, record, workflowId = randomUUID(), overrides = {}) =>
      createTypedMockWorkflow({
        workflowId,
        capability: c,
        record,
        identity,
        store,
        signer,
        approvalSecret: secret,
        journal,
        ...overrides,
      });
    try {
      for (const s of scenarios)
        for (const [index, [raw, expected]] of s.fixtures.entries()) {
          await t.test(s.capabilityId + ' fixture ' + (index + 1), async () => {
            const c = cap(s, index),
              id = randomUUID(),
              w = create(c, raw, id);
            await assert.rejects(w.commit(), /state rejected/);
            const p = await w.start();
            assert.deepEqual(p.proposal.args, {
              destination: c.destination,
              payload: expected,
            });
            assert.equal(w.state(), 'PROPOSED');
            assert.equal(w.mockActions().length, 0);
            await assert.rejects(
              w.review({
                reviewerId: identity.actor,
                proposalHash: p.proposalHash,
                accept: true,
              }),
            );
            await assert.rejects(
              w.review({ reviewerId, proposalHash: '0'.repeat(64), accept: true }),
            );
            await assert.rejects(w.commit(), /state rejected/);
            await w.review({ reviewerId, proposalHash: p.proposalHash, accept: true });
            const commits = await Promise.allSettled([w.commit(), w.commit(), w.commit()]);
            assert.equal(commits.filter((x) => x.status === 'fulfilled').length, 1);
            const result = commits.find((x) => x.status === 'fulfilled').value;
            assert.equal(result.state, 'VERIFIED');
            assert.deepEqual(w.mockActions(), [
              { name: 'record_mock_action', arguments: p.proposal.args },
            ]);
            const extra = new Pool({ connectionString: url, max: 1 });
            try {
              const events = await createPostgresMockWorkflowJournal(extra).read(id);
              assert.deepEqual(
                events.map((x) => x.body.state),
                ['READING', 'PROPOSED', 'APPROVED', 'COMMITTING', 'VERIFIED'],
              );
              assert.equal(verifyWorkflowJournal(id, events), true);
              assert.deepEqual(events.at(-1).body.details.receipt, result.receipt);
              assert.equal(
                (await verifyReceipt(result.receipt, signer.publicKey())).verified,
                true,
              );
              const bad = structuredClone(events);
              bad[1].body.details.proposal.args.destination = 'changed';
              assert.equal(verifyWorkflowJournal(id, bad), false);
              await assert.rejects(
                extra.query('DELETE FROM mock_workflow_audit.events WHERE workflow_id=$1', [
                  id,
                ]),
                /permission denied/,
              );
            } finally {
              await extra.end();
            }
            const duplicate = create(c, raw, id);
            await assert.rejects(duplicate.start(), /Journal unavailable/);
            assert.equal(duplicate.mockActions().length, 0);
            outputs.push({
              capability: c.capabilityId,
              fixture: index + 1,
              expected,
              actual: result.effect.arguments.payload,
              state: result.state,
              commits: 1,
            });
          });
        }
      const c = cap(scenarios[0], 0),
        raw = scenarios[0].fixtures[0][0];
      await t.test('review rejection and cancellation have no mock effect', async () => {
        for (const reject of [true, false]) {
          const w = create(c, raw),
            p = await w.start();
          if (reject)
            await w.review({ reviewerId, proposalHash: p.proposalHash, accept: false });
          else await w.abort();
          assert.equal(w.state(), 'ABORTED');
          await assert.rejects(w.commit());
          assert.equal(w.mockActions().length, 0);
        }
      });
      await t.test('malformed typed data stops workflow', async () => {
        const w = create(c, { ...raw, units: '17' });
        await assert.rejects(w.start(), /Proposal unavailable/);
        assert.equal(w.state(), 'FAILED');
        assert.equal(w.mockActions().length, 0);
      });
      await t.test('precommit journal failure prevents effects', async () => {
        const w = create(c, raw, randomUUID(), {
          journal: {
            read: journal.read,
            append: (e) =>
              e.state === 'COMMITTING' ? Promise.reject(Error('offline')) : journal.append(e),
          },
        });
        const p = await w.start();
        await w.review({ reviewerId, proposalHash: p.proposalHash, accept: true });
        await assert.rejects(w.commit(), /no dispatch/);
        assert.equal(w.mockActions().length, 0);
      });
      await t.test('posteffect journal failure remains uncertain, no repeat', async () => {
        const w = create(c, raw, randomUUID(), {
          journal: {
            read: journal.read,
            append: (e) =>
              e.state === 'VERIFIED' ? Promise.reject(Error('offline')) : journal.append(e),
          },
        });
        const p = await w.start();
        await w.review({ reviewerId, proposalHash: p.proposalHash, accept: true });
        await assert.rejects(w.commit(), /Uncertain/);
        assert.equal(w.state(), 'UNCERTAIN');
        assert.equal(w.mockActions().length, 1);
        await assert.rejects(w.commit());
        assert.equal(w.mockActions().length, 1);
        assert.equal((await w.audit()).at(-1).body.state, 'UNCERTAIN');
      });
      await t.test('lost approval acknowledgement cannot enable commit', async () => {
        const w = create(c, raw, randomUUID(), {
          journal: {
            read: journal.read,
            append: async (e) => {
              const d = await journal.append(e);
              if (e.state === 'APPROVED') throw Error('lost ack');
              return d;
            },
          },
        });
        const p = await w.start();
        await assert.rejects(
          w.review({ reviewerId, proposalHash: p.proposalHash, accept: true }),
        );
        await assert.rejects(w.commit());
        assert.equal(w.mockActions().length, 0);
        assert.equal((await w.audit()).at(-1).body.state, 'APPROVED');
      });
      console.log(
        JSON.stringify({
          scope: 'controlled mock workflow, no model or real effects',
          verifiedCases: outputs.length,
          outputs,
        }),
      );
    } finally {
      await pool.end();
    }
  },
);
