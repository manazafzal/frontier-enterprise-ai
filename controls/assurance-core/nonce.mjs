import { createHash } from 'node:crypto';
export function nonceKey(tenant, nonce) {
  if (![tenant, nonce].every(x => typeof x === 'string' && x.length)) throw Error('Missing nonce identity');
  return createHash('sha256').update(JSON.stringify([tenant, nonce])).digest('hex');
}
export const unavailable = () => ({accepted: false, reason: 'STORE_UNAVAILABLE'});
export async function claimNonce(store, {tenant, nonce, expiresAt}) {
  try {
    const answer = await store.consumeNonce(nonceKey(tenant, nonce), expiresAt);
    if (answer === true || answer?.accepted === true) return true;
    if (answer === false || answer?.reason === 'REPLAY_DETECTED') return false;
  } catch {
    return unavailable();
  }
  return unavailable();
}
