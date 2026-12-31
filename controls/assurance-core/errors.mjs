export function upstreamCode(e) {
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'UPSTREAM_TIMEOUT';
  if (e instanceof SyntaxError) return 'UPSTREAM_PARSE_ERROR';
  if (['UPSTREAM_TIMEOUT', 'UPSTREAM_PARSE_ERROR', 'UPSTREAM_LIMIT', 'UPSTREAM_HTTP'].includes(e?.code))
    return e.code;
  return 'UPSTREAM_UNAVAILABLE';
}
