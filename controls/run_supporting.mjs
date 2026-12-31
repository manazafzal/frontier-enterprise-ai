/* Native JS companion for JSON materialized by the shared Python injectors. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, operation] = process.argv.slice(2);
const load = (relative) => import(pathToFileURL(path.resolve(root, relative)).href);
const ledger = await load('apps/ledgertrace.mjs');
const grid = await load('apps/gridshift-live.mjs');
const filing = await load('apps/filingverifier.mjs');
const causal = await load('apps/causalguard.mjs');
const label = await load('supporting-browser/layer-c.mjs');

function fixtureFiling() {
  const f = (value, extra = {}) => ({
    val: value,
    accn: '0000320193-24-000001',
    filed: '2024-11-01',
    form: '10-K',
    end: filing.DEFAULT_INPUT.end,
    ...extra,
  });
  const duration = { start: filing.DEFAULT_INPUT.start };
  const tags = {
    Assets: f(100),
    LiabilitiesAndStockholdersEquity: f(100),
    Liabilities: f(25),
    StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: f(75),
    GrossProfit: f(30, duration),
    RevenueFromContractWithCustomerExcludingAssessedTax: f(80, duration),
    CostOfRevenue: f(50, duration),
  };
  return {
    cik: 320193,
    entityName: 'Synthetic shared fixture',
    facts: {
      'us-gaap': Object.fromEntries(
        Object.entries(tags).map(([key, value]) => [key, { units: { USD: [value] } }]),
      ),
    },
  };
}
if (operation === 'prepare') {
  const receipt = (await label.labelforge({ count: 30, noise: 0 })).details;
  const inputs = {
    ledgertrace: {
      events: [
        { accountId: 'A', eventId: 'U', type: 'usage', quantity: 2, unitPriceCents: 50 },
        {
          accountId: 'A',
          eventId: 'C',
          type: 'adjustment',
          deltaCents: -10,
          referenceId: 'U',
        },
      ],
      invoices: [{ accountId: 'A', totalCents: 90 }],
    },
    'gridshift-live': JSON.parse(
      fs.readFileSync(path.join(root, 'fixtures/gridshift-benchmark.json'), 'utf8'),
    ),
    filingverifier: fixtureFiling(),
    causalguard: causal.fixture(),
    labelforge: { journal: receipt.journal, count: receipt.count, head: receipt.head },
  };
  console.log(JSON.stringify(inputs));
} else if (operation === 'execute') {
  const { system, input } = JSON.parse(fs.readFileSync(0, 'utf8'));
  let observed;
  if (system === 'ledgertrace') observed = { decision: (await ledger.run(input)).decision };
  else if (system === 'gridshift-live') {
    try {
      const result =
        input.kind === 'archive'
          ? grid.historicalGate(input.fixture)
          : grid.fleetSummary(input.fixture);
      observed = { decision: result.decision ?? 'ACCEPT' };
    } catch {
      observed = { decision: 'REJECT' };
    }
  } else if (system === 'filingverifier')
    observed = { decision: filing.evaluate(input).decision };
  else if (system === 'causalguard') {
    const result = causal.estimateATE(input);
    observed = {
      decision: result.decision,
      ...(result.decision === 'ESTIMATE' ? { ate: result.metrics.ate } : {}),
    };
  } else if (system === 'labelforge') {
    const response = await label.verifyLabelJournal(input.journal, input.count, input.head);
    observed = { decision: response.ok ? 'ACCEPT' : 'REJECT' };
  } else throw Error('Unknown study');
  console.log(JSON.stringify(observed));
} else throw Error('Unknown adapter operation');
