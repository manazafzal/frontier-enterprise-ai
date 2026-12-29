// Display units are explicit; a value between zero and one is not necessarily a percentage.
const proportionMetrics = {
  evaldiff: new Set(['baselineAccuracy', 'candidateAccuracy']),
  'gridshift-live': new Set(['coverage', 'highDemandCoverage']),
  'chronicle-v2': new Set(['coverage']),
};
const deltaMetrics = new Set(['pairedDelta', 'recallDelta']);
const percentage = new Intl.NumberFormat('en-AU', {
  style: 'percent',
  maximumFractionDigits: 2,
});
const points = new Intl.NumberFormat('en-AU', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
const ordinaryNumber = new Intl.NumberFormat('en-AU', { maximumSignificantDigits: 5 });

export function formatMetric(app, key, value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—';
    if (proportionMetrics[app]?.has(key)) return percentage.format(value);
    if (app === 'evaldiff' && deltaMetrics.has(key)) return points.format(value * 100) + ' pp';
    if (key === 'mcnemarExactP' && value > 0 && value < 0.001) return value.toExponential(4);
    return Number.isInteger(value)
      ? value.toLocaleString('en-AU')
      : ordinaryNumber.format(value);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value))
    return value.map((item) => formatMetric(app, key, item)).join(' / ');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function parseRequestObject(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error('Request JSON must be an object');
  }
  return parsed;
}
