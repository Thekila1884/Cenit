import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORM_COMPANY_ID, requirePlatformAdmin } from '../server/platform-auth.js';
import { HttpError } from '../server/http-error.js';

const now = Date.now();
const claims = {
  uid: 'admin-1',
  role: 'admin',
  active: true,
  companyId: PLATFORM_COMPANY_ID,
  platformAdmin: true,
  mfaVerified: true,
  mfaVerifiedAt: now,
};

function createServices(overrides = {}) {
  const auth = {
    verifyIdToken: async (_token, checkRevoked) => {
      assert.equal(checkRevoked, true);
      return claims;
    },
    getUser: async () => ({
      uid: claims.uid,
      disabled: false,
      customClaims: {
        role: 'admin',
        active: true,
        companyId: PLATFORM_COMPANY_ID,
        platformAdmin: true,
      },
    }),
    ...overrides.auth,
  };
  const snapshots = {
    [`users/${claims.uid}`]: {
      exists: true,
      get: (field) => ({
        uid: claims.uid,
        active: true,
        role: 'admin',
        companyId: PLATFORM_COMPANY_ID,
      })[field],
    },
    [`companies/${PLATFORM_COMPANY_ID}`]: {
      exists: true,
      get: (field) => ({
        active: true,
        platformOwner: true,
        name: 'Vendors, S.A.',
      })[field],
    },
    ...overrides.snapshots,
  };
  const db = {
    doc: (path) => ({ get: async () => snapshots[path] }),
  };
  return { auth, db };
}

test('requires a current, non-revoked platform-admin session with recent MFA', async () => {
  const { auth, db } = createServices();
  const user = await requirePlatformAdmin(
    { headers: { authorization: 'Bearer valid-token' } },
    auth,
    db,
  );
  assert.equal(user.uid, claims.uid);
});

test('rejects a platform admin token without recent MFA before loading the account', async () => {
  const { auth, db } = createServices({
    auth: {
      verifyIdToken: async () => ({ ...claims, mfaVerified: false }),
      getUser: async () => {
        throw new Error('Account lookup should not occur.');
      },
    },
  });

  await assert.rejects(
    requirePlatformAdmin(
      { headers: { authorization: 'Bearer valid-token' } },
      auth,
      db,
    ),
    (error) => error instanceof HttpError && error.status === 403,
  );
});
