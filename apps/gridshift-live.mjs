import { upstreamCode } from '../controls/assurance-core/errors.mjs';
// Derived historical evidence only; raw AEMO rows not bundled.
import benchmark from '../fixtures/gridshift-benchmark.json' with { type: 'json' };
const NEM = 'https://nempulse.com.au/api/v1/public/';
const WEATHER =
  'https://api.open-meteo.com/v1/forecast?latitude=-37.81&longitude=144.96&' +
  'hourly=temperature_2m,wind_gusts_10m&forecast_days=2&timezone=UTC';
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const frac = (x) => finite(x) && x >= 0 && x <= 1;
export function wilson(k, n, z = 1.95996398454) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || k > n || n <= 0)
    throw Error('Invalid binomial sample');
  const p = k / n,
    d = 1 + (z * z) / n,
    c = (p + (z * z) / (2 * n)) / d,
    r = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - r), Math.min(1, c + r)];
}
export function historicalGate(b = benchmark) {
  const all = b?.stress_groups?.['all held-out'],
    high = b?.stress_groups?.['train-defined high demand'],
    rest = b?.stress_groups?.['remaining held-out demand'];
  const covered = (group) => {
    if (
      !group ||
      !Number.isSafeInteger(group.n) ||
      group.n <= 0 ||
      !frac(group.reserve_coverage)
    )
      throw Error('Malformed archived evidence');
    const n = group.reserve_coverage * group.n;
    const rounded = Math.round(n);
    if (Math.abs(n - rounded) > 1e-8) throw Error('Fractional archived covered count');
    return rounded;
  };
  const allCovered = covered(all),
    highCovered = covered(high),
    restCovered = covered(rest);
  if (
    all.n !== high.n + rest.n ||
    allCovered !== highCovered + restCovered ||
    b.splits?.holdout?.hours !== all.n ||
    b.candidate?.n !== all.n ||
    b.baseline?.n !== all.n ||
    !Array.isArray(b.daily) ||
    b.daily.length * 24 !== all.n
  )
    throw Error('Archived holdout totals disagree');
  const days = new Set();
  let misses = 0,
    highHours = 0,
    prior = null,
    dailyCandidate = 0,
    dailyBaseline = 0;
  for (const day of b.daily) {
    const date =
      typeof day?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date)
        ? Date.parse(day.date + 'T00:00:00Z')
        : NaN;
    if (
      !Number.isFinite(date) ||
      new Date(date).toISOString().slice(0, 10) !== day.date ||
      days.has(day.date) ||
      (prior !== null && date - prior !== 86400000) ||
      !Number.isInteger(day.uncovered_hours) ||
      day.uncovered_hours < 0 ||
      day.uncovered_hours > 24 ||
      !Number.isInteger(day.high_hours) ||
      day.high_hours < 0 ||
      day.high_hours > 24 ||
      !frac(day.coverage) ||
      Math.abs(day.coverage * 24 + day.uncovered_hours - 24) > 1e-8 ||
      !finite(day.candidate_mae) ||
      day.candidate_mae < 0 ||
      !finite(day.baseline_mae) ||
      day.baseline_mae < 0
    )
      throw Error('Malformed archived daily evidence');
    days.add(day.date);
    prior = date;
    misses += day.uncovered_hours;
    highHours += day.high_hours;
    dailyCandidate += day.candidate_mae;
    dailyBaseline += day.baseline_mae;
  }
  if (
    misses !== all.n - allCovered ||
    highHours !== high.n ||
    b.daily[0]?.date !== b.splits.holdout.start ||
    b.daily.at(-1)?.date !== b.splits.holdout.end ||
    Math.abs(dailyCandidate / days.size - b.candidate.mae_mw) > 1e-7 ||
    Math.abs(dailyBaseline / days.size - b.baseline.mae_mw) > 1e-7
  )
    throw Error('Archived daily and stress aggregates disagree');
  if (
    !Number.isInteger(all.n) ||
    !Number.isInteger(high.n) ||
    !frac(all.reserve_coverage) ||
    !frac(high.reserve_coverage) ||
    !finite(b.reserve_mw) ||
    b.reserve_mw < 0 ||
    high.n > all.n ||
    !finite(b.candidate.mae_mw) ||
    b.candidate.mae_mw < 0 ||
    !finite(b.candidate.max_underforecast_mw) ||
    b.candidate.max_underforecast_mw < 0 ||
    !finite(b.baseline.mae_mw) ||
    b.baseline.mae_mw <= 0
  )
    throw Error('Malformed archived evidence');
  const checks = [
    {
      check: 'MAE ratio against validation-selected baseline',
      observed: b.candidate.mae_mw / b.baseline.mae_mw,
      threshold: 1,
      operator: '<=',
      pass: b.candidate.mae_mw <= b.baseline.mae_mw,
    },
    {
      check: 'Holdout coverage',
      observed: all.reserve_coverage,
      threshold: 0.9,
      operator: '>=',
      pass: all.reserve_coverage >= 0.9,
    },
    {
      check: 'High-demand coverage',
      observed: high.reserve_coverage,
      threshold: 0.85,
      operator: '>=',
      pass: high.reserve_coverage >= 0.85,
    },
    {
      check: 'High-demand sample count',
      observed: high.n,
      threshold: 48,
      operator: '>=',
      pass: high.n >= 48,
    },
  ];
  return {
    decision: checks.every((c) => c.pass) ? 'PASS LAB CHECKS ONLY' : 'BLOCK',
    checks,
    reserveMw: b.reserve_mw,
    holdoutHours: all.n,
    missHours: all.n - allCovered,
    holdoutCoverage: all.reserve_coverage,
    coverageWilson: wilson(allCovered, all.n),
    highDemandHours: high.n,
    highDemandMissHours: high.n - highCovered,
    highDemandCoverage: high.reserve_coverage,
    highDemandWilson: wilson(highCovered, high.n),
    worstUnderforecastMw: b.candidate.max_underforecast_mw,
    worstReserveShortfallMw: Math.max(0, b.candidate.max_underforecast_mw - b.reserve_mw),
    worstDay: b.daily
      .slice()
      .sort(
        (a, b) => b.uncovered_hours - a.uncovered_hours || b.candidate_mae - a.candidate_mae,
      )[0],
  };
}
export function weatherSummary(data, now = new Date()) {
  const h = data?.hourly,
    u = data?.hourly_units;
  if (
    data?.utc_offset_seconds !== 0 ||
    u?.temperature_2m !== '°C' ||
    u?.wind_gusts_10m !== 'km/h' ||
    !Array.isArray(h?.time) ||
    h.time.length < 1 ||
    h.time.length > 384 ||
    h.temperature_2m?.length !== h.time.length ||
    h.wind_gusts_10m?.length !== h.time.length
  )
    throw Error('Invalid weather schema/units');
  let prior = -Infinity;
  const selected = [];
  for (let i = 0; i < h.time.length; i++) {
    const t = Date.parse(h.time[i] + 'Z'),
      heat = h.temperature_2m[i],
      gust = h.wind_gusts_10m[i];
    if (
      !Number.isFinite(t) ||
      (prior !== -Infinity && t - prior !== 3600000) ||
      !finite(heat) ||
      !finite(gust) ||
      heat < -90 ||
      heat > 70 ||
      gust < 0 ||
      gust > 500
    )
      throw Error('Weather series invalid');
    prior = t;
    if (t >= +now && t < +now + 86400000)
      selected.push({ time: h.time[i] + 'Z', temperatureC: heat, gustKmh: gust });
  }
  if (selected.length !== 24) throw Error('Incomplete 24-hour forecast');
  return {
    forecast: true,
    maxTempC: Math.max(...selected.map((x) => x.temperatureC)),
    maxGustKmh: Math.max(...selected.map((x) => x.gustKmh)),
    heatHours: selected.filter((x) => x.temperatureC >= 35).length,
    gustHours: selected.filter((x) => x.gustKmh >= 70).length,
    thresholds: { heatC: 35, gustKmh: 70 },
    series: selected,
  };
}
export function congestionSummary(payload, now = new Date()) {
  const d = payload?.data,
    units = d?.units;
  if (
    !Array.isArray(units) ||
    units.length > 2000 ||
    !Number.isInteger(d.days_covered) ||
    d.days_covered < 1 ||
    d.days_covered > 366 ||
    !Number.isInteger(d.days_requested) ||
    d.days_covered > d.days_requested ||
    !Number.isFinite(Date.parse(d.covered_through))
  )
    throw Error('Invalid congestion schema');
  const rows = units.filter((x) => x.region === 'VIC1');
  const ids = new Set();
  let intervals = 0,
    charge = 0,
    discharge = 0;
  for (const r of rows) {
    if (
      typeof r.duid !== 'string' ||
      ids.has(r.duid) ||
      !Number.isInteger(r.intervals) ||
      r.intervals < 1 ||
      r.intervals > d.days_covered * 288 ||
      !Number.isInteger(r.charge_limited_intervals) ||
      !Number.isInteger(r.discharge_limited_intervals) ||
      r.charge_limited_intervals < 0 ||
      r.discharge_limited_intervals < 0 ||
      r.charge_limited_intervals > r.intervals ||
      r.discharge_limited_intervals > r.intervals
    )
      throw Error('Invalid congestion row');
    ids.add(r.duid);
    intervals += r.intervals;
    charge += r.charge_limited_intervals;
    discharge += r.discharge_limited_intervals;
  }
  if (!intervals) throw Error('No VIC1 exposure records');
  return {
    region: 'VIC1',
    units: rows.length,
    unitIntervals: intervals,
    chargeExposure: charge / intervals,
    dischargeExposure: discharge / intervals,
    coveredThrough: d.covered_through,
    range: { start: d.start, end: d.end },
    daysCovered: d.days_covered,
    stale: (+now - Date.parse(d.covered_through)) / 86400000 > 3,
    sourceAsAt: payload.meta?.as_at ?? null,
    meaning:
      'Interval-weighted exposure; not simultaneous region congestion, lost revenue or available reserve.',
  };
}
export function fleetSummary(payload) {
  const rows = payload?.data;
  if (!Array.isArray(rows) || rows.length > 2000) throw Error('Invalid battery registry');
  const vic = rows.filter((r) => r.region === 'VIC1'),
    ids = new Set();
  let power = 0,
    energy = 0,
    missingEnergy = 0;
  for (const r of vic) {
    if (
      typeof r.duid !== 'string' ||
      ids.has(r.duid) ||
      !finite(r.capacity_mw) ||
      r.capacity_mw <= 0
    )
      throw Error('Invalid battery identification/power');
    ids.add(r.duid);
    power += r.capacity_mw;
    if (r.capacity_mwh === null || r.capacity_mwh === undefined) {
      missingEnergy++;
      continue;
    }
    if (!finite(r.capacity_mwh) || r.capacity_mwh <= 0) throw Error('Invalid energy capacity');
    energy += r.capacity_mwh;
  }
  if (!vic.length) throw Error('No Victorian battery records');
  return {
    region: 'VIC1',
    registeredUnits: vic.length,
    registeredMw: power,
    knownCapacityMwh: energy,
    missingEnergyUnits: missingEnergy,
    sourceAsAt: payload.meta?.as_at ?? null,
    meaning:
      'Registered nameplate capacities only; no dispatch, availability or state of charge inferred.',
  };
}
function dateUTC(now, days) {
  return new Date(+now + days * 86400000).toISOString().slice(0, 10);
}
export async function run(input = {}, ctx = {}) {
  if (
    input === null ||
    typeof input !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    return {
      decision: 'BLOCK',
      summary: 'Supply a valid request object.',
      metrics: {},
      details: { code: 'VALIDATION_FAILED' },
      limitations: ['No source was queried.'],
    };
  if (input.region !== undefined && input.region !== 'VIC1')
    throw Error('Only VIC1 historical gate is supported');
  const now = new Date();
  const h = historicalGate();
  const query = '?date_from=' + dateUTC(now, -31) + '&date_to=' + dateUTC(now, -2);
  const sources = await Promise.all(
    [
      [
        'nempulse',
        'congestion',
        NEM + 'congestion' + query,
        86400,
        (x) => congestionSummary(x, now),
      ],
      ['nempulse', 'fleet', NEM + 'duids', 3600, fleetSummary],
      ['open-meteo', 'weather', WEATHER, 1800, (x) => weatherSummary(x, now)],
    ].map(async ([id, name, url, ttlSeconds, parse]) => {
      try {
        if (typeof ctx.fetchJson !== 'function') throw Error('Server fetch unavailable');
        const r = await ctx.fetchJson(id, url, { ttlSeconds });
        if (!['LIVE API', 'CACHED LIVE'].includes(r?.provenance?.status))
          throw Error('No verified source provenance');
        return {
          name,
          url,
          available: true,
          provenance: r.provenance,
          summary: parse(r.data),
        };
      } catch (e) {
        return {
          name,
          url,
          available: false,
          code: upstreamCode(e),
          ...(Number.isInteger(e?.status) && e.status >= 400 && e.status <= 599
            ? {httpStatus: e.status} : {}),
          error: 'Upstream unavailable or response not valid; no live value reported',
          provenance: { status: 'UNAVAILABLE' },
        };
      }
    }),
  );
  const live = Object.fromEntries(sources.map((s) => [s.name, s]));
  return {
    decision: h.decision,
    summary:
      'Historical VIC1 forecast gate ' +
      h.decision +
      '; recent battery/congestion/weather feeds are context only, not validated live reserve or dispatch guidance.',
    metrics: {
      holdoutHours: h.holdoutHours,
      missHours: h.missHours,
      coverage: h.holdoutCoverage,
      highDemandHours: h.highDemandHours,
      highDemandCoverage: h.highDemandCoverage,
      reserveMw: h.reserveMw,
      worstReserveShortfallMw: h.worstReserveShortfallMw,
      liveSources: sources.filter((s) => s.available).length,
    },
    details: {
      historical: {
        ...h,
        provenance: 'BUNDLED FIXTURE — archived real AEMO VIC1 2025 derived benchmark',
        benchmarkSha256: benchmark.sha256,
        source: benchmark.dataset.source,
        sourcePage: benchmark.dataset.source_page,
        splits: benchmark.splits,
        daily: benchmark.daily,
      },
      feeds: live,
    },
    limitations: [
      'This tool has no control or dispatch integration.',
      'NEMPulse aggregates are not real-time reserve availability; weather is a ' +
        'model forecast for Melbourne, not a statewide observed condition.',
      'No weather or battery feature was trained or calibrated jointly on the ' +
        'archived VIC1 model; no live reserve forecast inferred.',
      'Wilson intervals are descriptive; correlated hourly residuals violate the independent-binomial assumption.',
      'AEMO 2025 holdout threshold was decided before testing; high-demand ' +
        'slice is sparse. No operational recommendation or promotion.',
      'Sources: NEMPulse and AEMO (NEMPulse derived metrics CC BY 4.0); Open-Meteo forecast data.',
    ],
  };
}
export default run;
