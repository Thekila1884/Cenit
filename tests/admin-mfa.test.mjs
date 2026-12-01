import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createTotpUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  hasRecentAdminMfa,
  matchingTotpStep,
  totpCodeForStep,
} from '../server/admin-mfa.js';

const encryptionKey = Buffer.alloc(32, 7).toString('base64');

test('generates and validates time-based codes, including clock drift and replay checks', () => {
  const secret = generateTotpSecret();
  const now = 1_700_000_000_000;
  const step = Math.floor(now / 30_000);
  const code = totpCodeForStep(secret, step);

  assert.match(secret, /^[A-Z2-7]+$/);
  assert.equal(matchingTotpStep(secret, code, now), step);
  assert.equal(matchingTotpStep(secret, totpCodeForStep(secret, step - 1), now), step - 1);
  assert.equal(matchingTotpStep(secret, code, now, step), null);
  assert.equal(matchingTotpStep(secret, '12345', now), null);
});

test('matches the RFC 6238 SHA-1 test vector', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totpCodeForStep(secret, 1), '287082');
});

test('encrypts the TOTP secret and rejects tampering or invalid key sizes', () => {
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, encryptionKey, 'admin-1234');

  assert.notEqual(encrypted.ciphertext, secret);
  assert.equal(decryptTotpSecret(encrypted, encryptionKey, 'admin-1234'), secret);
  assert.throws(() => decryptTotpSecret(encrypted, encryptionKey, 'different-user'));
  assert.throws(() => decryptTotpSecret(
    { ...encrypted, tag: Buffer.alloc(16).toString('base64') },
    encryptionKey,
    'admin-1234',
  ));
  assert.throws(() => encryptTotpSecret(secret, Buffer.alloc(16).toString('base64')));
});

test('builds a standard authenticator URI and validates MFA claim expiry', () => {
  const uri = createTotpUri('JBSWY3DPEHPK3PXP', 'admin@example.com');
  const now = 1_700_000_000_000;

  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.match(uri, /issuer=Cenit/);
  assert.equal(hasRecentAdminMfa({ mfaVerified: true, mfaVerifiedAt: now }, now), true);
  assert.equal(hasRecentAdminMfa({ mfaVerified: true, mfaVerifiedAt: now - 8 * 60 * 60 * 1000 }, now), false);
  assert.equal(hasRecentAdminMfa({ mfaVerified: true, mfaVerifiedAt: now + 31_000 }, now), false);
});
