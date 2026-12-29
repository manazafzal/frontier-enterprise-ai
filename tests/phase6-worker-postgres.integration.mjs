import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { handle } from '../worker.mjs';
import {
  BGE_M3,
  createPgEmbeddingStore,
  createPgEmbeddingCache,
  createBudgetServiceHandler,
} from '../bge-m3.mjs';

const connectionString = process.env.PHASE6_TEST_DATABASE_URL;
const path = 'http://localhost/api/frontier/v1/run/chronicle-v2';
const publicQuery = 'commercial leasing inquiries public contact desk';
const restrictedQuery = 'overnight hotel accommodation reimbursement cap';
const leasingQuery = 'commercial lease evidence checklist signed lease amendment';
const vector = (text) => {
  // Deliberately a test double: proves adapter shape/schema, not semantic quality.
  const v = Array(1024).fill(0);
  v[text.includes('lease') ? 1 : 0] = 1;
  return v;
};

test(
  'Worker + real scoped PostgreSQL + private budget service + cache; no live provider',
  { timeout: 30000 },
  async () => {
    assert.ok(connectionString, 'Disposable local PostgreSQL runtime credential required');
    assert.ok(['127.0.0.1', 'localhost'].includes(new URL(connectionString).hostname));
    const pool = new Pool({ connectionString, max: 16 });
    const store = {
      kind: 'LOCAL_POSTGRES_SCOPED_DEMO',
      async chronicleSearchV2({ role, validAt, knownAt }) {
        const { rows } = await pool.query(
          'select * from public.frontier_chronicle_demo_v2_fetch($1,$2::date,$3::date)',
          [role, validAt, knownAt],
        );
        return rows;
      },
    };
    const budget = createPgEmbeddingStore(pool);
    const cache = createPgEmbeddingCache(pool);
    const budgetHandler = createBudgetServiceHandler(budget);
    const calls = [];
    const fakeAI = {
      async run(model, input) {
        assert.equal(model, BGE_M3);
        calls.push([...input.text]);
        return { shape: [input.text.length, 1024], data: input.text.map(vector) };
      },
    };
    // Emulate the Worker binding interface with actual local PostgreSQL storage;
    // this is not Cloudflare infrastructure or provider inference.
    const env = {
      CHRONICLE_BGE_M3_ENABLED: '1',
      AI: fakeAI,
      CHRONICLE_EMBEDDING_BUDGET: {
        fetch: (url, opts) => budgetHandler(new Request(url, opts)),
      },
      CHRONICLE_EMBEDDING_CACHE: {
        get: (key) => cache.get(key.replace(/^chronicle:embedding:/, '')),
        put: (key, value) =>
          cache.put(key.replace(/^chronicle:embedding:/, ''), JSON.parse(value)),
      },
    };
    async function request(input, bindings = env, lookup = store) {
      const result = await handle(
        new Request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mode: 'live', ...input }),
        }),
        bindings,
        { local: true, store: lookup },
      );
      assert.equal(result.status, 200);
      return (await result.json()).result;
    }
    try {
      const offline = await request({ query: publicQuery }, { AI: fakeAI });
      assert.equal(offline.decision, 'EVIDENCE');
      assert.equal(offline.details.demoRole, 'public');
      assert.equal(offline.details.retrieval, 'BM25_ONLY');
      assert.equal(calls.length, 0);
      const fixtureOffline = await request({
        mode: 'fixture',
        demoRole: 'public',
        query: publicQuery,
      });
      assert.equal(fixtureOffline.details.retrieval, 'BM25_ONLY');
      assert.equal(calls.length, 0);
      const oaic = 'OAIC guidance privacy policy personal information significant decisions';
      const legal = await request({ demoRole: 'public', query: oaic }, {});
      assert.equal(legal.decision, 'EVIDENCE');
      assert.ok(legal.details.citation.source.startsWith('https://www.oaic.gov.au/'));
      assert.equal(legal.details.citation.validFrom, '2026-12-10');
      const earlier = await request(
        {
          demoRole: 'public',
          query: oaic,
          validAt: '2026-12-09',
          knownAt: '2026-12-09',
        },
        {},
      );
      assert.equal(earlier.decision, 'ABSTAIN');
      const p = await request({ demoRole: 'public', query: publicQuery });
      assert.equal(p.decision, 'EVIDENCE');
      assert.equal(p.details.retrieval, 'BGE-M3');
      assert.equal(calls.length, 1);
      assert.ok(
        calls[0].every(
          (s) =>
            !/\$240|\$999|\$800|AML onboarding file|signed lease and any executed amendment/.test(
              s,
            ),
        ),
      );
      const warm = await request({ demoRole: 'public', query: publicQuery });
      assert.equal(warm.decision, 'EVIDENCE');
      assert.equal(warm.details.retrieval, 'BGE-M3');
      assert.equal(calls.length, 1);
      const l = await request({ demoRole: 'leasing', query: leasingQuery });
      assert.equal(l.decision, 'EVIDENCE');
      assert.match(l.summary, /signed lease/i);
      assert.equal(calls.length, 2);
      const c = await request({ demoRole: 'compliance', query: restrictedQuery });
      assert.equal(c.decision, 'EVIDENCE');
      assert.match(c.summary, /240/);
      assert.equal(calls.length, 3);
      const down = await request({ demoRole: 'public', query: restrictedQuery });
      assert.equal(down.decision, 'ABSTAIN');
      assert.ok(!JSON.stringify(down).includes('240'));
      assert.ok(!JSON.stringify(down).includes('travel-2026-corrected'));
      assert.equal(calls.length, 4); // new, permitted synthetic query, public docs only
      assert.ok(calls[3].every((s) => !/\$240|\$999|\$800|AML onboarding file/.test(s)));
      const invalid = await request({
        demoRole: 'public',
        tenant: 'other',
        groups: ['compliance'],
      });
      assert.equal(invalid.decision, 'ABSTAIN');
      assert.equal(calls.length, 4);
      const custom = await request({
        demoRole: 'compliance',
        query: 'private arbitrary input xyz',
      });
      assert.equal(custom.details.retrieval, 'BM25_ONLY');
      assert.equal(calls.length, 4);
      let legacyCalls = 0;
      const legacy = await request({}, env, {
        kind: 'LEGACY',
        chronicleSearch: async () => {
          legacyCalls++;
          return [];
        },
      });
      assert.equal(legacy.decision, 'ABSTAIN');
      assert.equal(legacyCalls, 0);
      const day = new Date().toISOString().slice(0, 10);
      // Runtime role cannot read budget table; zero/adjustment prohibited.
      // App reservations can be filled in 70-neuron blocks until another is denied.
      let exhausted = false;
      for (let i = 0; i < 150; i++) {
        const r = await budget.reserve({ day, neurons: 70 });
        if (!r?.accepted) {
          exhausted = true;
          break;
        }
      }
      assert.ok(exhausted);
      const before = calls.length;
      const denied = await request({ demoRole: 'leasing', query: restrictedQuery });
      assert.equal(denied.details.retrieval, 'BM25_ONLY');
      assert.equal(calls.length, before);
      const proof = {
        status: 'PASS',
        source: 'Real PostgreSQL 17 scoped synthetic data + real atomic reservation/cache',
        defaultPublic: offline.details.demoRole,
        offlineMode: offline.details.retrieval,
        explicitFixtureNoProvider: true,
        officialOaicCurrentCite: 'EVIDENCE',
        beforeCommencement: earlier.decision,
        activeModelProduction: false,
        providerTestDoubleCalls: calls.length,
        cacheHitNoAdditionalProviderCall: true,
        publicRestrictedEvidence: down.decision,
        complianceEvidence: 'fictional $240 policy',
        leasingEvidence: 'fictional signed lease checklist',
        arbitraryTextNeverSentToProvider: true,
        forgedIdentity: invalid.decision,
        legacyDbNotInvoked: true,
        deniedBudgetFallback: denied.details.retrieval,
        roleScopeBeforeEmbedding: true,
        noHostedDatabaseOrProvider: true,
      };
      console.log(JSON.stringify(proof));
      if (process.env.PHASE6_WORKER_EVIDENCE) {
        await writeFile(
          process.env.PHASE6_WORKER_EVIDENCE,
          JSON.stringify(proof, null, 2) + '\n',
        );
      }
    } finally {
      await pool.end();
    }
  },
);
