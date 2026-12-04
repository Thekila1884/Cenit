import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isRateLimited, isSameOrigin } from '../request-guards.js';
import { createAuditLogEntry, newAuditLogRef } from '../audit-log.js';
import { requirePlatformAdmin } from '../platform-auth.js';
import { requireTenantUser } from '../tenant-auth.js';

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });
  if (isRateLimited(request, 'reactivate-user')) {
    return response.status(429).json({ error: 'Espera un minuto antes de reactivar otro usuario.' });
  }

  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const actor = await requireTenantUser(request, auth, db);
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Solo un administrador puede reactivar usuarios.');
    }

    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const targetUid = typeof data.uid === 'string' ? data.uid.trim() : '';
    if (!targetUid || targetUid.length > 128 || targetUid.includes('/')) {
      throw new HttpError(400, 'No se pudo identificar al usuario seleccionado.');
    }
    if (targetUid === actor.uid) throw new HttpError(409, 'No puedes reactivar tu propia cuenta.');

    const targetRef = db.doc(`users/${targetUid}`);
    const targetSnapshot = await targetRef.get();
    if (!targetSnapshot.exists) throw new HttpError(404, 'No se encontró el perfil del usuario.');
    const targetProfile = targetSnapshot.data();
    if (targetProfile.uid !== targetUid) {
      throw new HttpError(409, 'El perfil del usuario requiere revisión antes de reactivarlo.');
    }
    if (targetProfile.companyId !== actor.companyId) {
      throw new HttpError(403, 'Solo puedes reactivar usuarios de tu empresa.');
    }
    if (!['admin', 'agent', 'user'].includes(targetProfile.role)) {
      throw new HttpError(409, 'El rol del usuario requiere revisión antes de reactivarlo.');
    }
    if (targetProfile.active === true && !targetProfile.deletedAt) {
      return response.status(200).json({ reactivated: true, alreadyActive: true });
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
      await requirePlatformAdmin(request, auth, db);
    }

    await auth.updateUser(targetUid, { disabled: false });
    await auth.setCustomUserClaims(targetUid, {
      ...(targetAuth.customClaims ?? {}),
      role: targetProfile.role,
      active: true,
      companyId: targetProfile.companyId,
    });

    const auditRef = newAuditLogRef(db);
    const reactivated = await db.runTransaction(async (transaction) => {
      const latest = await transaction.get(targetRef);
      if (!latest.exists || latest.get('uid') !== targetUid) {
        throw new HttpError(404, 'No se encontró el perfil del usuario.');
      }
      if (latest.get('companyId') !== actor.companyId) {
        throw new HttpError(403, 'Solo puedes reactivar usuarios de tu empresa.');
      }
      if (latest.get('active') === true && !latest.get('deletedAt')) return false;

      transaction.update(targetRef, {
        active: true,
        deletedAt: FieldValue.delete(),
        deletedBy: FieldValue.delete(),
        lastDeactivatedAt: latest.get('deletedAt') ?? latest.get('lastDeactivatedAt') ?? null,
        lastDeactivatedBy: latest.get('deletedBy') ?? latest.get('lastDeactivatedBy') ?? null,
        lastReactivatedAt: FieldValue.serverTimestamp(),
      });
      transaction.create(auditRef, createAuditLogEntry(FieldValue, {
        actorUid: actor.uid,
        companyId: actor.companyId,
        action: 'user.access_restored',
        targetType: 'user',
        targetId: targetUid,
        details: { targetRole: targetProfile.role },
      }));
      return true;
    });

    return response.status(200).json({ reactivated: true, alreadyActive: !reactivated });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('User reactivation failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo reactivar el acceso del usuario.' });
  }
}
