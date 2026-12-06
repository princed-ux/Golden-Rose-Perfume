import { createHmac, timingSafeEqual } from 'node:crypto';

export const RECOVERY_MAX_AGE_SECONDS = 15 * 60;

type Identity = { id: string; updated_at?: string };

export function recoverySigningKey() {
  const value = process.env.GOLDEN_ROSE_RECOVERY_SIGNING_KEY?.trim();
  return value && /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : null;
}

function signature(payload: string, key: Buffer) {
  return createHmac('sha256', key).update('golden-rose:password-recovery:v1:').update(payload).digest();
}

export function issueRecoveryProof(user: Identity, sessionId: string, key: Buffer, now = Date.now()) {
  if (!user.id || !user.updated_at || !sessionId) return null;
  const expires = now + RECOVERY_MAX_AGE_SECONDS * 1000;
  const payload = Buffer.from(JSON.stringify([user.id, sessionId, user.updated_at, expires])).toString('base64url');
  return payload + '.' + signature(payload, key).toString('base64url');
}

export function validRecoveryProof(marker: string | undefined, user: Identity, sessionId: string, key: Buffer, now = Date.now()) {
  if (!marker || marker.length > 1024 || !user.updated_at) return false;
  const [payload, mac, extra] = marker.split('.');
  if (extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(payload ?? '') || !/^[A-Za-z0-9_-]{43}$/.test(mac ?? '')) return false;
  const signed = Buffer.from(mac, 'base64url');
  if (signed.length !== 32 || signed.toString('base64url') !== mac || !timingSafeEqual(signature(payload, key), signed)) return false;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Array.isArray(parsed) || parsed.length !== 4) return false;
    const [userId, proofSession, accountRevision, expires] = parsed;
    return userId === user.id && proofSession === sessionId && accountRevision === user.updated_at &&
      Number.isSafeInteger(expires) && expires > now && expires <= now + RECOVERY_MAX_AGE_SECONDS * 1000;
  } catch {
    return false;
  }
}
