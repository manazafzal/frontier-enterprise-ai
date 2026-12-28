import test from 'node:test';
import assert from 'node:assert/strict';
import {
  run,
  historicalGate,
  wilson,
  weatherSummary,
  congestionSummary,
  fleetSummary,
} from '../apps/gridshift-live.mjs';
const now = new Date('2026-12-28T06:20Z');
const weather = {
  utc_offset_seconds: 0,
  hourly_units: { temperature_2m: '°C', wind_gusts_10m: 'km/h' },
  hourly: {
    time: Array.from({ length: 48 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 28, i)).toISOString().slice(0, 16),
    ),
    temperature_2m: Array(48).fill(35),
    wind_gusts_10m: Array(48).fill(71),
  },
};
const cong = {
  data: {
    days_covered: 30,
    days_requested: 30,
    start: '2026-11-27',
    end: '2026-12-26',
    covered_through: '2026-12-26',
    units: [
      {
        duid: 'A',
        region: 'VIC1',
        intervals: 100,
        charge_limited_intervals: 20,
        discharge_limited_intervals: 10,
      },
      {
        duid: 'B',
        region: 'VIC1',
        intervals: 300,
        charge_limited_intervals: 20,
        discharge_limited_intervals: 35,
      },
      {
        duid: 'C',
        region: 'SA1',
        intervals: 100,
        charge_limited_intervals: 100,
        discharge_limited_intervals: 100,
      },
    ],
  },
};
const fleet = {
  data: [
    { duid: 'A', region: 'VIC1', capacity_mw: 50, capacity_mwh: 100 },
    { duid: 'B', region: 'VIC1', capacity_mw: 20, capacity_mwh: null },
  ],
};
test('historical evidence stays blocked; no holdout retuning', () => {
  let g = historicalGate();
  assert.equal(g.decision, 'BLOCK');
  assert.equal(g.holdoutHours, 1464);
  assert.equal(g.missHours, 89);
  assert.equal(g.highDemandMissHours, 7);
  assert.equal(g.highDemandCoverage, 0.125);
  assert.equal(g.checks.filter((c) => !c.pass).length, 2);
  assert.ok(g.worstReserveShortfallMw > 1200);
});
test('Wilson sparse sample interval, reject invalid counts', () => {
  const [l, u] = wilson(1, 8);
  assert.ok(l > 0 && u > 0.45 && u < 0.5);
  assert.throws(() => wilson(9, 8));
  assert.throws(() => wilson(0, 0));
});
test('weather actual unit and 24 future hours', () => {
  let x = weatherSummary(weather, now);
  assert.equal(x.series.length, 24);
  assert.equal(x.heatHours, 24);
  assert.equal(x.gustHours, 24);
});
test('weather refuses wrong units, nulls, stale forecast and duplicate timestamps', () => {
  for (const tweak of [
    (x) => (x.hourly_units.temperature_2m = '°F'),
    (x) => (x.hourly.temperature_2m[2] = null),
    (x) => (x.hourly.time[4] = x.hourly.time[3]),
  ]) {
    let x = structuredClone(weather);
    tweak(x);
    assert.throws(() => weatherSummary(x, now));
  }
  assert.throws(() => weatherSummary(weather, new Date('2026-12-30')));
});
test('congestion interval weighted and regional scope, not unit average', () => {
  let x = congestionSummary(cong, now);
  assert.equal(x.units, 2);
  assert.equal(x.unitIntervals, 400);
  assert.equal(x.chargeExposure, 0.1);
  assert.equal(x.dischargeExposure, 0.1125);
});
test('congestion stale marked explicitly, duplicates and invalid denominator refused', () => {
  assert.equal(congestionSummary(cong, new Date('2027-01-01')).stale, true);
  for (const tweak of [
    (x) => x.data.units.push(x.data.units[0]),
    (x) => (x.data.units[0].intervals = 0),
    (x) => (x.data.units[0].charge_limited_intervals = 101),
  ]) {
    let x = structuredClone(cong);
    tweak(x);
    assert.throws(() => congestionSummary(x, now));
  }
});
test('fleet differentiates power, energy and missing capacity', () => {
  let x = fleetSummary(fleet);
  assert.equal(x.registeredMw, 70);
  assert.equal(x.knownCapacityMwh, 100);
  assert.equal(x.missingEnergyUnits, 1);
});
test('fleet duplicate and negative rejected', () => {
  let x = structuredClone(fleet);
  x.data.push(x.data[0]);
  assert.throws(() => fleetSummary(x));
  x = structuredClone(fleet);
  x.data[0].capacity_mwh = -1;
  assert.throws(() => fleetSummary(x));
});
test('all feed failures remain unavailable not fabricated live; gate persists', async () => {
  const x = await run(
    {},
    {
      fetchJson: async () => {
        throw Error('down');
      },
    },
  );
  assert.equal(x.decision, 'BLOCK');
  assert.equal(x.metrics.liveSources, 0);
  assert.ok(Object.values(x.details.feeds).every((s) => !s.available));
});
test('server fetch exclusively allowlisted endpoints; provenance preserved', async () => {
  let called = [];
  let x = await run(
    {},
    {
      fetchJson: async (id, url) => {
        called.push([id, url]);
        return {
          data: url.includes('congestion') ? cong : url.includes('duids') ? fleet : weather,
          provenance: { status: 'CACHED LIVE', fetchedAt: '2026-12-28T00:00Z' },
        };
      },
    },
  );
  assert.equal(x.decision, 'BLOCK');
  assert.equal(called.length, 3);
  assert.ok(
    called.every(
      ([id, url]) => ['nempulse', 'open-meteo'].includes(id) && url.startsWith('https://'),
    ),
  );
  assert.equal(x.details.feeds.fleet.provenance.status, 'CACHED LIVE');
});
test('other historical region refused', async () =>
  assert.rejects(() => run({ region: 'NSW1' })));
