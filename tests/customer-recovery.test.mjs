import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { issueRecoveryProof, RECOVERY_MAX_AGE_SECONDS, validRecoveryProof } from '../src/lib/customer/recovery-proof.ts';

const customer = { id: 'customer-a', updated_at: '2026-12-06T18:00:00Z' };
const session = 'session-a';
const key = randomBytes(32);
const now = 1796551200000;

test('recovery authorizes only the freshly verified identity and session', () => {
  const marker = issueRecoveryProof(customer, session, key, now);
  assert.equal(validRecoveryProof(marker, customer, session, key, now), true);
  assert.equal(validRecoveryProof(session, customer, session, key, now), false);
  assert.equal(validRecoveryProof(marker, { ...customer, id: 'other' }, session, key, now), false);
  assert.equal(validRecoveryProof(marker, customer, 'other-session', key, now), false);
  assert.equal(validRecoveryProof(marker, customer, session, randomBytes(32), now), false);
});

test('recovery rejects tampering, expiration, and replay after a password change', () => {
  const marker = issueRecoveryProof(customer, session, key, now);
  const [, mac] = marker.split('.');
  const edited = Buffer.from(JSON.stringify(['customer-a', session, customer.updated_at, now + 60000])).toString('base64url');
  assert.equal(validRecoveryProof(edited + '.' + mac, customer, session, key, now), false);
  assert.equal(validRecoveryProof(marker + '.extra', customer, session, key, now), false);
  assert.equal(validRecoveryProof(marker, { ...customer, updated_at: '2026-12-06T18:00:02Z' }, session, key, now + 2000), false);
  assert.equal(validRecoveryProof(marker, customer, session, key, now + RECOVERY_MAX_AGE_SECONDS * 1000), false);
  assert.equal(issueRecoveryProof({ id: customer.id }, session, key, now), null);
});
