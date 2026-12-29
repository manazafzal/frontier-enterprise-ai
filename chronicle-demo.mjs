// These are selectable demonstration roles in a wholly fictional corpus.
// They are not authenticated identities, and must never authorize customer data.
const roles = Object.freeze({
  public: Object.freeze(['public']),
  leasing: Object.freeze(['public', 'leasing']),
  compliance: Object.freeze(['public', 'leasing', 'compliance']),
});
export function resolveDemoRole(role) {
  const name = role === undefined ? 'public' : role;
  if (typeof name !== 'string' || !Object.hasOwn(roles, name)) return null;
  return Object.freeze({ tenant: 'demo', role: name, groups: roles[name] });
}
export const strictDate = (x) =>
  typeof x === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
export function demoRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  // No caller-supplied identity or unexpected control fields.
  if (
    Object.keys(input).some(
      (k) => !['mode', 'demoRole', 'query', 'validAt', 'knownAt'].includes(k),
    )
  )
    return null;
  if (input.mode !== undefined && !['fixture', 'live'].includes(input.mode)) return null;
  return resolveDemoRole(input.demoRole);
}
