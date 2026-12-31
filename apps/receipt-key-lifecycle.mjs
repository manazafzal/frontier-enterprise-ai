import { createHash } from 'node:crypto';
import { createReceiptSigner } from './agent-receipt.mjs';
import {
  exactObject, validPublicMaterial, verifyReceipt,
} from '../web/agent-gateway/verify/receipt-format.mjs';

// An operator-provisioned snapshot, never an authority supplied by a receipt.
// This local contract does not provide a KMS or independent timestamping.
const fields = ['algorithm', 'keyId', 'publicKey', 'state', 'notBefore', 'notAfter', 'retiredAt'];
const states = new Set(['PENDING', 'ACTIVE', 'VERIFY_ONLY', 'REVOKED']);
const isoMs = (value) => {
  if (typeof value !== 'string') throw Error('UTC interval required');
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) throw Error('UTC interval required');
  return ms;
};
const material = ({ algorithm, keyId, publicKey }) => ({ algorithm, keyId, publicKey });

export function loadReceiptKeyRegistry(snapshot) {
  if (!exactObject(snapshot, ['v', 'keys']) || snapshot.v !== 1 ||
      !Array.isArray(snapshot.keys) || snapshot.keys.length < 1 || snapshot.keys.length > 32) {
    throw Error('Invalid key registry');
  }
  const entries = new Map();
  for (const row of snapshot.keys) {
    if (!exactObject(row, fields) || !states.has(row.state) || !validPublicMaterial(material(row))) {
      throw Error('Invalid registry key');
    }
    if (createHash('sha256').update(Buffer.from(row.publicKey, 'base64url')).digest('hex') !== row.keyId ||
        entries.has(row.keyId)) throw Error('Duplicate or mismatched key fingerprint');
    const start = isoMs(row.notBefore);
    const end = isoMs(row.notAfter);
    const retired = row.retiredAt === null ? null : isoMs(row.retiredAt);
    if (end <= start || (retired !== null && (retired <= start || retired > end)) ||
        (row.state === 'VERIFY_ONLY' && retired === null) ||
        (['ACTIVE', 'PENDING'].includes(row.state) && retired !== null)) {
      throw Error('Invalid key lifecycle interval');
    }
    entries.set(row.keyId, Object.freeze({ ...row, start, end, retired }));
  }
  if ([...entries.values()].filter((row) => row.state === 'ACTIVE').length !== 1) {
    throw Error('Exactly one active signing key required');
  }
  return Object.freeze({
    get: (keyId) => entries.get(keyId),
    active: () => [...entries.values()].find((row) => row.state === 'ACTIVE'),
  });
}

const inside = (entry, time) => time >= entry.start && time < Math.min(entry.end, entry.retired ?? entry.end);

export function createLifecycleReceiptSigner(privateKey, snapshot, clock = Date.now) {
  const registry = loadReceiptKeyRegistry(snapshot);
  const signer = createReceiptSigner(privateKey);
  const entry = registry.active();
  if (entry.keyId !== signer.publicKey().keyId) throw Error('Signing key does not match active registry entry');
  function assertActive() {
    const now = clock();
    if (!Number.isFinite(now) || !inside(entry, now)) throw Error('Active signing key outside its validity window');
    return now;
  }
  assertActive();
  return Object.freeze({
    publicKey: signer.publicKey,
    async sign(receipt) {
      const now = assertActive();
      const at = isoMs(receipt?.at);
      if (!inside(entry, at) || at < now - 60_000 || at > now + 5_000) {
        throw Error('Receipt timestamp outside signing window');
      }
      return signer.sign(receipt);
    },
  });
}

export async function verifyLifecycleReceipt(envelope, registrySnapshot) {
  try {
    const entry = loadReceiptKeyRegistry(registrySnapshot).get(envelope?.keyId);
    if (!entry || !['ACTIVE', 'VERIFY_ONLY'].includes(entry.state)) {
      return { verified: false, reason: 'Registry key unavailable for verification' };
    }
    const result = await verifyReceipt(envelope, material(entry));
    if (!result.verified) return result;
    if (!inside(entry, isoMs(result.receipt.at))) {
      return { verified: false, reason: 'Receipt timestamp outside key validity window' };
    }
    return { ...result, trustedTimestamp: false, keyState: entry.state };
  } catch {
    return { verified: false, reason: 'Invalid trusted registry or receipt' };
  }
}
