// Keep the original JSON representation for ordinary payloads. Big integers
// use a reserved type so 42n, 42 and "42" stay distinct.
export function canonical(value, { strict = false, depth = 0 } = {}) {
  const active = new Set();
  function visit(v, level) {
    if (level > 24) throw Error('maximum depth exceeded');
    if (v === null || ['string', 'boolean'].includes(typeof v)) return JSON.stringify(v);
    if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
    if (!strict && typeof v === 'bigint') return '{"$integer":' + JSON.stringify(v.toString()) + '}';
    if (typeof v !== 'object') throw Error('not bounded JSON');
    if (active.has(v)) throw Error('circular data');
    active.add(v);
    let json;
    if (Array.isArray(v)) {
      json = '[' + Array.from(v, x => visit(strict ? x : x ?? null, level + 1)).join(',') + ']';
    } else {
      if (Object.getPrototypeOf(v) !== Object.prototype &&
          (strict || Object.getPrototypeOf(v) !== null)) throw Error('not bounded JSON');
      if (!strict && Object.hasOwn(v, '$integer')) throw Error('reserved integer tag');
      json = '{' + Object.keys(v).filter(k => strict || v[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + visit(v[k], level + 1)).join(',') + '}';
    }
    active.delete(v);
    return json;
  }
  return visit(value, depth);
}
