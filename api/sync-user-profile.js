import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { hasRecentAdminMfa } from '../server/admin-mfa.js';
import { isValidCompanyId } from '../server/tenant-auth.js';

const roles = new Set(['admin', 'agent', 'user']);

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  try {
    const { auth, db } = await getFirebaseAdmin();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match) throw new HttpError(401, 'Inicia sesión para continuar.');

    let claims;
    try {
      claims = await auth.verifyIdToken(match[1]);
    } catch {
      throw new HttpError(401, 'La sesión no es válida. Inicia sesión nuevamente.');
    }

    const userRecord = await auth.getUser(claims.uid);
    if (userRecord.disabled) throw new HttpError(403, 'La cuenta está desactivada.');

    const profileRef = db.doc(`users/${claims.uid}`);
    const profileSnapshot = await profileRef.get();
    if (!profileSnapshot.exists) throw new HttpError(403, 'El perfil no está autorizado.');
    const profile = profileSnapshot.data();
    if (profile.deletedAt) {
      throw new HttpError(
        403,
        'Tu acceso fue eliminado por un administrador. Si crees que esto fue un error, pulsa «Reportar error» para solicitar una revisión.',
      );
    }
    if (profile.uid !== claims.uid || profile.active !== true
      || !roles.has(profile.role) || !isValidCompanyId(profile.companyId)) {
      throw new HttpError(403, 'El perfil está inactivo o requiere revisión.');
    }

    const companySnapshot = await db.doc(`companies/${profile.companyId}`).get();
    if (!companySnapshot.exists || companySnapshot.get('active') !== true
      || companySnapshot.get('status') === 'deleted') {
      throw new HttpError(403, 'La empresa está pausada o eliminada. Contacta a Vendors, S.A.');
    }

    let mfaEnrollmentRequired = false;
    if (profile.role === 'admin') {
      const factorSnapshot = await db.doc(`adminMfaFactors/${claims.uid}`).get();
      const factorEnabled = factorSnapshot.exists && factorSnapshot.get('enabled') === true;
      if (profile.mfaEnabled === true && !factorEnabled) {
        throw new HttpError(403, 'La configuración del segundo factor requiere revisión.');
      }
      if (factorEnabled && profile.mfaEnabled !== true) {
        throw new HttpError(403, 'El perfil del administrador requiere revisión de MFA.');
      }
      mfaEnrollmentRequired = !factorEnabled;
    }

    const customClaims = userRecord.customClaims ?? {};
    const claimsUpdated = customClaims.role !== profile.role || customClaims.active !== true
      || customClaims.companyId !== profile.companyId;
    if (claimsUpdated) {
      await auth.setCustomUserClaims(userRecord.uid, {
        ...customClaims,
        role: profile.role,
        active: true,
        companyId: profile.companyId,
      });
    }
    if (mfaEnrollmentRequired) {
      return response.status(200).json({
        mfaEnrollmentRequired: true,
        emailVerified: userRecord.emailVerified,
      });
    }
    if (profile.role === 'admin' && !hasRecentAdminMfa(claims)) {
      return response.status(200).json({
        mfaChallengeRequired: true,
        companyId: profile.companyId,
      });
    }
    return response.status(200).json({
      synced: true,
      tokenRefreshRequired: claimsUpdated && profile.role !== 'admin',
      emailVerified: userRecord.emailVerified,
    });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('User profile synchronization failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo verificar el estado de la cuenta.' });
  }
}
