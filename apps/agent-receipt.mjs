import { createHash, createPrivateKey, createPublicKey,
  generateKeyPairSync, sign as edSign } from 'node:crypto';
import { canonicalReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';

const isPrivateObject = (k) => k && typeof k === 'object' && k.type === 'private';

export function createReceiptSigner(privateKey) {
  // A server-controlled key only. Never take a key from an incoming request,
  // nor export the private material or silently generate one in server mode.
  if (!privateKey) throw Error('Ed25519 receipt signing key is required');
  const key = isPrivateObject(privateKey) ? privateKey : createPrivateKey(privateKey);
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519')
    throw Error('Ed25519 private key required');
  const jwk = createPublicKey(key).export({ format: 'jwk' });
  const raw = Buffer.from(jwk.x, 'base64url');
  if (raw.length !== 32) throw Error('Invalid Ed25519 public key');
  const keyId = createHash('sha256').update(raw).digest('hex');
  const material = Object.freeze({ algorithm: 'Ed25519', keyId, publicKey: jwk.x });
  return Object.freeze({
    publicKey: () => ({ ...material }),
    async sign(receipt) {
      const receiptJson = canonicalReceipt(receipt);
      const signature = edSign(null, Buffer.from(receiptJson, 'utf8'), key).toString('base64url');
      return { algorithm: 'Ed25519', keyId, receiptJson, signature };
    },
  });
}

// Deliberately explicit; local isolated research only, not production startup.
export function createEphemeralReceiptSigner() {
  return createReceiptSigner(generateKeyPairSync('ed25519').privateKey);
}
