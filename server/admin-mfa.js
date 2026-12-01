import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export const ADMIN_MFA_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function decodeEncryptionKey(encodedKey) {
  if (typeof encodedKey !== 'string' || !encodedKey.trim()) {
    throw new Error('MFA_ENCRYPTION_KEY is required.');
  }
  const normalized = encodedKey.trim();
  const key = Buffer.from(normalized, 'base64');
  if (key.length !== 32 || key.toString('base64') !== normalized) {
    throw new Error('MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  }
  return key;
}

function encodeBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  let output = '';
  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value) {
  const normalized = value.replace(/=+$/, '').toUpperCase();
  if (!/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid TOTP secret.');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of normalized) {
    buffer = (buffer << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(20));
}

export function createTotpUri(secret, email) {
  const issuer = 'Cenit';
  const label = encodeURIComponent(`${issuer}:${email}`);
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function encryptTotpSecret(secret, encodedKey, associatedData = '') {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', decodeEncryptionKey(encodedKey), iv);
  if (associatedData) cipher.setAAD(Buffer.from(associatedData));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptTotpSecret(encryptedSecret, encodedKey, associatedData = '') {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    decodeEncryptionKey(encodedKey),
    Buffer.from(encryptedSecret.iv, 'base64'),
  );
  if (associatedData) decipher.setAAD(Buffer.from(associatedData));
  decipher.setAuthTag(Buffer.from(encryptedSecret.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedSecret.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function totpCodeForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24)
    | ((digest[offset + 1] & 255) << 16)
    | ((digest[offset + 2] & 255) << 8)
    | (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function matchingTotpStep(secret, code, now = Date.now(), lastAcceptedStep = -1) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const currentStep = Math.floor(now / 30_000);
  const supplied = Buffer.from(code);
  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (step <= lastAcceptedStep || step < 0) continue;
    const expected = Buffer.from(totpCodeForStep(secret, step));
    if (timingSafeEqual(supplied, expected)) return step;
  }
  return null;
}

export function hasRecentAdminMfa(claims, now = Date.now()) {
  const verifiedAt = claims?.mfaVerifiedAt;
  return claims?.mfaVerified === true
    && Number.isSafeInteger(verifiedAt)
    && verifiedAt <= now + 30_000
    && now - verifiedAt < ADMIN_MFA_SESSION_TTL_MS;
}
