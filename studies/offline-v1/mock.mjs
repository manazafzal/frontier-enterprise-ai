// Local simulation only. Deliberately no transport, credential handling or live mode.
export function compare(
  ids,
  cleared,
  fixtures,
  { enabled = false, limit = 0, tokens = 0, deadline = 0 } = {},
) {
  const out = [];
  if (!enabled) return { state: 'DISABLED', calls: 0, out };
  if (
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(tokens) ||
    !Number.isSafeInteger(deadline) ||
    new Set(ids).size !== ids.length ||
    !ids.length ||
    ids.some((id) => !cleared.has(id))
  )
    throw Error('scope');
  let calls = 0,
    ms = 0;
  for (const id of ids) {
    for (let i = 0; i < 3; i++) {
      if (calls >= limit || tokens < 64 || ms >= deadline)
        return { state: 'BUDGET_STOP', calls, out, n: ids.length };
      calls++;
      tokens -= 64;
      const r = fixtures[id]?.[i];
      if (!r) return { state: 'INTERRUPTED', calls, out, n: ids.length };
      if (!Number.isSafeInteger(r.ms) || r.ms < 0) throw Error('time');
      ms += r.ms;
      if (ms >= deadline) return { state: 'TIMEOUT', calls, out, n: ids.length };
      if ((r.http === 429 || r.http >= 500) && i < 2) {
        ms += Math.max(100 * 2 ** i + 17 * i, r.retryAfterMs ?? 0);
        continue;
      }
      const status =
        r.http !== 200
          ? 'ERROR'
          : r.finish !== 'STOP'
            ? 'REFUSAL'
            : !['A', 'B'].includes(r.text)
              ? 'INVALID'
              : 'OK';
      out.push({
        id,
        status,
        finish: r.finish,
        version: r.version,
        usage: r.usage,
        ms: r.ms,
        label: status === 'OK' ? r.text : null,
      });
      break;
    }
  }
  return { state: 'MOCK_ONLY', calls, out, n: ids.length };
}
