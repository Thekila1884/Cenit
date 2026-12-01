import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { createAuditLogEntry, newAuditLogRef } from '../server/audit-log.js';
import { requireTenantUser } from '../server/tenant-auth.js';

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const actor = await requireTenantUser(request, auth, db);
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Solo un administrador puede cambiar departamentos.');
    }

    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const uid = typeof data.uid === 'string' ? data.uid.trim() : '';
    const department = typeof data.department === 'string' ? data.department.trim() : null;
    if (!uid || uid.length > 128 || uid.includes('/')) {
      throw new HttpError(400, 'No se pudo identificar al usuario seleccionado.');
    }
    if (department === null || department.length > 120) {
      throw new HttpError(400, 'El departamento no puede superar los 120 caracteres.');
    }

    const targetRef = db.doc(`users/${uid}`);
    const settingsRef = db.doc(`companySettings/${actor.companyId}`);
    const auditRef = newAuditLogRef(db);
    const changed = await db.runTransaction(async (transaction) => {
      const [targetSnapshot, settingsSnapshot] = await Promise.all([
        transaction.get(targetRef),
        transaction.get(settingsRef),
      ]);
      if (!targetSnapshot.exists) throw new HttpError(404, 'No se encontró el perfil del usuario.');
      const targetProfile = targetSnapshot.data();
      if (targetProfile.uid !== uid) {
        throw new HttpError(409, 'El perfil del usuario requiere revisión.');
      }
      if (targetProfile.companyId !== actor.companyId) {
        throw new HttpError(403, 'Solo puedes cambiar departamentos de usuarios de tu empresa.');
      }
      if (targetProfile.active !== true || targetProfile.deletedAt) {
        throw new HttpError(409, 'Solo se pueden editar usuarios activos.');
      }
      if (targetProfile.department === department) return false;
      const configuredDepartments = settingsSnapshot.get('departments');
      if (department && (!Array.isArray(configuredDepartments) || !configuredDepartments.includes(department))) {
        throw new HttpError(400, 'Selecciona un departamento configurado para esta empresa.');
      }
      transaction.update(targetRef, { department });
      transaction.create(auditRef, createAuditLogEntry(FieldValue, {
        actorUid: actor.uid,
        companyId: actor.companyId,
        action: 'user.department_changed',
        targetType: 'user',
        targetId: uid,
        details: { before: targetProfile.department ?? '', after: department },
      }));
      return true;
    });

    return response.status(200).json({ updated: true, unchanged: !changed, department });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('User department update failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo actualizar el departamento.' });
  }
}
