import { hasRecentAdminMfa } from './admin-mfa.js';
import { HttpError } from './http-error.js';

export const PLATFORM_COMPANY_ID = '2391046346';

export async function requirePlatformAdmin(request, auth, db) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
  if (!match) throw new HttpError(401, 'Inicia sesión con una cuenta autorizada de Vendors.');

  let claims;
  try {
    claims = await auth.verifyIdToken(match[1], true);
  } catch {
    throw new HttpError(401, 'La sesión no es válida. Inicia sesión nuevamente.');
  }
  if (claims.platformAdmin !== true
    || claims.active !== true
    || claims.role !== 'admin'
    || claims.companyId !== PLATFORM_COMPANY_ID
    || !hasRecentAdminMfa(claims)) {
    throw new HttpError(403, 'No tienes permiso para gestionar empresas o debes completar MFA.');
  }

  let user;
  try {
    user = await auth.getUser(claims.uid);
  } catch {
    throw new HttpError(403, 'La cuenta no tiene permisos activos para gestionar empresas.');
  }
  if (user.disabled
    || user.customClaims?.platformAdmin !== true
    || user.customClaims?.active !== true
    || user.customClaims?.role !== 'admin'
    || user.customClaims?.companyId !== PLATFORM_COMPANY_ID) {
    throw new HttpError(403, 'La cuenta no tiene permisos activos para gestionar empresas.');
  }

  const profileSnapshot = await db.doc(`users/${user.uid}`).get();
  if (!profileSnapshot.exists
    || profileSnapshot.get('uid') !== user.uid
    || profileSnapshot.get('active') !== true
    || profileSnapshot.get('role') !== 'admin'
    || profileSnapshot.get('companyId') !== PLATFORM_COMPANY_ID) {
    throw new HttpError(403, 'El perfil no está autorizado para gestionar empresas.');
  }

  const companySnapshot = await db.doc(`companies/${PLATFORM_COMPANY_ID}`).get();
  if (!companySnapshot.exists
    || companySnapshot.get('active') !== true
    || companySnapshot.get('platformOwner') !== true
    || companySnapshot.get('name') !== 'Vendors, S.A.') {
    throw new HttpError(403, 'Solo la empresa activa de Vendors, S.A. puede gestionar empresas.');
  }
  return user;
}
