import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isRateLimited, isSameOrigin } from '../request-guards.js';
import { createAuditLogEntry, newAuditLogRef } from '../audit-log.js';
import { requireTenantUser } from '../tenant-auth.js';

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });
  if (isRateLimited(request, 'delete-user')) {
    return response.status(429).json({ error: 'Espera un minuto antes de eliminar otro usuario.' });
  }

  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const actor = await requireTenantUser(request, auth, db);
    if (actor.role !== 'admin') throw new HttpError(403, 'Solo un administrador puede eliminar usuarios.');

    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const targetUid = typeof data.uid === 'string' ? data.uid.trim() : '';
    if (!targetUid || targetUid.length > 128 || targetUid.includes('/')) {
      throw new HttpError(400, 'No se pudo identificar al usuario seleccionado.');
    }
    if (targetUid === actor.uid) {
      throw new HttpError(409, 'No puedes eliminar tu propia cuenta.');
    }

    let targetAuth;
    try {
      targetAuth = await auth.getUser(targetUid);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error
        && error.code === 'auth/user-not-found') {
        throw new HttpError(404, 'No se encontró la cuenta de Firebase.');
      }
      throw error;
    }
    if (targetAuth.customClaims?.platformAdmin === true) {
      throw new HttpError(409, 'No se puede eliminar la cuenta administradora de la plataforma.');
    }

    const targetRef = db.doc(`users/${targetUid}`);
    const auditRef = newAuditLogRef(db);
    const deactivatedNow = await db.runTransaction(async (transaction) => {
      const targetSnapshot = await transaction.get(targetRef);
      if (!targetSnapshot.exists) throw new HttpError(404, 'No se encontró el perfil del usuario.');
      const targetProfile = targetSnapshot.data();
      if (targetProfile.uid !== targetUid) {
        throw new HttpError(409, 'El perfil del usuario requiere revisión antes de eliminarlo.');
      }
      if (targetProfile.companyId !== actor.companyId) {
        throw new HttpError(403, 'Solo puedes eliminar usuarios de tu empresa.');
      }
      if (targetProfile.deletedAt) {
        if (targetProfile.active !== false) transaction.update(targetRef, { active: false });
        return false;
      }
      if (targetProfile.active !== true) {
        throw new HttpError(409, 'El usuario ya está inactivo.');
      }

      if (targetProfile.role === 'admin') {
        const tenantUsersQuery = db.collection('users').where('companyId', '==', actor.companyId);
        const tenantUsers = await transaction.get(tenantUsersQuery);
        const activeAdminCount = tenantUsers.docs.filter((snapshot) =>
          snapshot.get('active') === true && snapshot.get('role') === 'admin').length;
        if (activeAdminCount <= 1) {
          throw new HttpError(409, 'No puedes eliminar al único administrador activo de la empresa.');
        }
      }

      transaction.update(targetRef, {
        active: false,
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: actor.uid,
        lastDeactivatedAt: FieldValue.serverTimestamp(),
        lastDeactivatedBy: actor.uid,
      });
      transaction.create(auditRef, createAuditLogEntry(FieldValue, {
        actorUid: actor.uid,
        companyId: actor.companyId,
        action: 'user.access_revoked',
        targetType: 'user',
        targetId: targetUid,
        details: { targetRole: targetProfile.role },
      }));
      return true;
    });

    return response.status(200).json({ deleted: true, alreadyDeleted: !deactivatedNow });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('User deactivation failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo eliminar el acceso del usuario.' });
  }
}
