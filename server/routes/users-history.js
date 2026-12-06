import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isRateLimited, isSameOrigin } from '../request-guards.js';
import { requireTenantUser } from '../tenant-auth.js';

const roles = new Set(['admin', 'agent', 'user']);
const AUTH_LOOKUP_BATCH_SIZE = 100;

function toIsoDate(value) {
  if (!value) return null;
  const date = typeof value.toDate === 'function'
    ? value.toDate()
    : value instanceof Date
      ? value
      : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function userHistoryRecord(snapshot, companyId) {
  const profile = snapshot.data();
  if (profile.uid !== snapshot.id || profile.companyId !== companyId
    || !roles.has(profile.role) || typeof profile.active !== 'boolean') {
    throw new HttpError(409, 'Un perfil de usuario requiere revisión antes de exportar el histórico.');
  }
  return {
    uid: snapshot.id,
    name: typeof profile.name === 'string' ? profile.name : '',
    email: typeof profile.email === 'string' ? profile.email : '',
    companyId,
    department: typeof profile.department === 'string' ? profile.department : '',
    role: profile.role,
    active: profile.active,
    createdAt: toIsoDate(profile.createdAt),
    deletedAt: toIsoDate(profile.deletedAt),
    deletedBy: typeof profile.deletedBy === 'string' ? profile.deletedBy : '',
    lastDeactivatedAt: toIsoDate(profile.lastDeactivatedAt ?? profile.deletedAt),
    lastDeactivatedBy: typeof profile.lastDeactivatedBy === 'string'
      ? profile.lastDeactivatedBy
      : typeof profile.deletedBy === 'string'
        ? profile.deletedBy
        : '',
    lastReactivatedAt: toIsoDate(profile.lastReactivatedAt),
    lastSignInAt: null,
  };
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  try {
    const { auth, db } = await getFirebaseAdmin();
    const actor = await requireTenantUser(request, auth, db);
    if (actor.role !== 'admin') {
      throw new HttpError(403, 'Solo un administrador puede descargar el histórico de usuarios.');
    }
    if (isRateLimited(request, 'users-history', actor.uid)) {
      return response.status(429).json({ error: 'Espera un minuto antes de descargar otro histórico.' });
    }

    const profileSnapshot = await db.collection('users')
      .where('companyId', '==', actor.companyId)
      .get();
    const records = profileSnapshot.docs.map((snapshot) => userHistoryRecord(snapshot, actor.companyId));
    const usersByUid = new Map(records.map((user) => [user.uid, user]));

    for (let index = 0; index < records.length; index += AUTH_LOOKUP_BATCH_SIZE) {
      const batch = records.slice(index, index + AUTH_LOOKUP_BATCH_SIZE);
      const authUsers = await auth.getUsers(batch.map(({ uid }) => ({ uid })));
      for (const account of authUsers.users) {
        const user = usersByUid.get(account.uid);
        const lastSignInAt = account.metadata.lastSignInTime;
        if (user && lastSignInAt) {
          const parsed = new Date(lastSignInAt);
          user.lastSignInAt = Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
        }
      }
    }

    records.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return response.status(200).json({ users: records });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('User history retrieval failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo cargar el histórico de usuarios.' });
  }
}
