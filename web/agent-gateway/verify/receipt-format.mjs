// Closed schema for a research action receipt. Public, runtime-independent code.
const FIELDS = ['v', 'tenant', 'actor', 'action', 'requestHash', 'decision',
  'resultHash', 'nonce', 'idempotencyKey', 'at'];
const HEX = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_.:-]{1,160}$/;
const TOOL = /^[A-Za-z0-9_.:-]{1,128}$/;

export function exactObject(value, keys) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k));
}

export function validReceipt(value) {
  if (!exactObject(value, FIELDS)) return false;
  if (value.v !== 1 || typeof value.tenant !== 'string' || !ID.test(value.tenant) ||
    typeof value.actor !== 'string' || !ID.test(value.actor) ||
    typeof value.action !== 'string' || !TOOL.test(value.action) ||
    typeof value.requestHash !== 'string' || !HEX.test(value.requestHash) ||
    !['ALLOW', 'REVIEW', 'DENY'].includes(value.decision)) return false;
  const validOptionalHash = (x) => x === null || (typeof x === 'string' && HEX.test(x));
  const validOptionalId = (x) => x === null || (typeof x === 'string' && ID.test(x));
  if (!validOptionalHash(value.resultHash) || !validOptionalId(value.nonce) ||
    !validOptionalId(value.idempotencyKey)) return false;
  if (value.decision !== 'ALLOW' && value.resultHash !== null) return false;
  if (value.decision === 'ALLOW' && value.idempotencyKey === null) return false;
  if (typeof value.at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.at))
    return false;
  const ms = Date.parse(value.at);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.at;
}

export function canonicalReceipt(value) {
  if (!validReceipt(value)) throw Error('Invalid receipt schema');
  // Sorted closed-schema keys; values have only scalar JSON types.
  return '{' + Object.keys(value).sort()
    .map((k) => JSON.stringify(k) + ':' + JSON.stringify(value[k])).join(',') + '}';
}

export function parseCanonicalReceipt(text) {
  if (typeof text !== 'string' || text.length > 4096) throw Error('Invalid receipt text');
  const value = JSON.parse(text);
  // Exact re-encoding prevents duplicate keys, whitespace/encoding ambiguity,
  // ignored fields and other non-canonical serializations.
  if (canonicalReceipt(value) !== text) throw Error('Receipt is not canonical JSON');
  return value;
}

export function decodeBase64url(text, size) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text) ||
    text.length !== Math.ceil(size * 8 / 6)) throw Error('Invalid base64url encoding');
  const raw = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
  if (raw.length !== size) throw Error('Wrong byte length');
  const canonical = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (canonical !== text) throw Error('Non-canonical base64url');
  return raw;
}

export const hexBytes = (raw) => Array.from(raw, (x) => x.toString(16).padStart(2, '0')).join('');
export function validPublicMaterial(value) {
  if (!exactObject(value, ['algorithm', 'keyId', 'publicKey']) ||
    value.algorithm !== 'Ed25519' || typeof value.keyId !== 'string' ||
    !HEX.test(value.keyId)) return false;
  try { decodeBase64url(value.publicKey, 32); return true; } catch { return false; }
}

export async function verifyReceipt(envelope, trustedMaterial, subtle = globalThis.crypto?.subtle) {
  try {
    if (!subtle || !validPublicMaterial(trustedMaterial) ||
      !exactObject(envelope, ['algorithm', 'keyId', 'receiptJson', 'signature']) ||
      envelope.algorithm !== 'Ed25519' || envelope.keyId !== trustedMaterial.keyId)
      return { verified: false, reason: 'Key or envelope rejected' };
    const rawKey = decodeBase64url(trustedMaterial.publicKey, 32);
    if (hexBytes(new Uint8Array(await subtle.digest('SHA-256', rawKey))) !== trustedMaterial.keyId)
      return { verified: false, reason: 'Trusted key fingerprint mismatch' };
    if (typeof envelope.receiptJson !== 'string' || envelope.receiptJson.length > 4096)
      return { verified: false, reason: 'Receipt text rejected' };
    const key = await subtle.importKey('raw', rawKey, { name: 'Ed25519' }, false, ['verify']);
    const signature = decodeBase64url(envelope.signature, 64);
    const bytes = new TextEncoder().encode(envelope.receiptJson);
    if (!await subtle.verify('Ed25519', key, signature, bytes))
      return { verified: false, reason: 'Signature does not match exact receipt bytes' };
    const receipt = parseCanonicalReceipt(envelope.receiptJson);
    return { verified: true, receipt, reason: 'Signature and canonical receipt schema verified' };
  } catch (error) {
    if (error?.name === 'NotSupportedError')
      return { verified: false, reason: 'Ed25519 Web Crypto is unavailable in this browser' };
    return { verified: false, reason: 'Malformed receipt or unavailable verification' };
  }
}
