import { randomInt, randomBytes } from 'node:crypto';
import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin, isValidEmail } from '../server/request-guards.js';
import { isValidCompanyId } from '../server/tenant-auth.js';
import { sendEmail } from '../server/resend.js';

const PLATFORM_COMPANY_ID = '2391046346';

function responseStatus(company) {
  if (company.status === 'deleted') return 'deleted';
  return company.active === true ? 'active' : 'paused';
}

async function requirePlatformAdmin(request, auth, db) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
  if (!match) throw new HttpError(401, 'Inicia sesión con una cuenta autorizada de Vendors.');

  let claims;
  try {
    claims = await auth.verifyIdToken(match[1]);
  } catch {
    throw new HttpError(401, 'La sesión no es válida. Inicia sesión nuevamente.');
  }
  if (claims.platformAdmin !== true) throw new HttpError(403, 'No tienes permiso para gestionar empresas.');

  let user;
  try {
    user = await auth.getUser(claims.uid);
  } catch {
    throw new HttpError(403, 'La cuenta no tiene permisos activos para gestionar empresas.');
  }
  if (user.disabled || user.customClaims?.platformAdmin !== true) {
    throw new HttpError(403, 'La cuenta no tiene permisos activos para gestionar empresas.');
  }
  const profileSnapshot = await db.doc(`users/${user.uid}`).get();
  if (!profileSnapshot.exists || profileSnapshot.get('active') !== true
    || profileSnapshot.get('role') !== 'admin') {
    throw new HttpError(403, 'El perfil no está autorizado para gestionar empresas.');
  }
  const companyId = profileSnapshot.get('companyId');
  if (!isValidCompanyId(companyId) || companyId !== PLATFORM_COMPANY_ID) {
    throw new HttpError(403, 'Solo la empresa autorizada puede gestionar el módulo de empresas.');
  }
  const companySnapshot = await db.doc(`companies/${companyId}`).get();
  if (!companySnapshot.exists || companySnapshot.get('active') !== true
    || companySnapshot.get('platformOwner') !== true
    || companySnapshot.get('name') !== 'Vendors, S.A.') {
    throw new HttpError(403, 'Solo la empresa activa de Vendors, S.A. puede gestionar empresas.');
  }
  return user;
}

async function createCompany(data, services) {
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const adminName = typeof data.adminName === 'string' ? data.adminName.trim() : '';
  const adminEmail = typeof data.adminEmail === 'string' ? data.adminEmail.trim().toLowerCase() : '';
  if (!name || name.length > 120 || !adminName || adminName.length > 120 || !isValidEmail(adminEmail)) {
    throw new HttpError(400, 'Verifica el nombre de empresa y los datos del administrador.');
  }

  const existingCompanies = await services.db.collection('companies').get();
  const usedIds = new Set(existingCompanies.docs.map((company) => company.id));
  let companyRef;
  const firstCandidate = randomInt(0, 10_000);
  for (let offset = 0; offset < 10_000; offset++) {
    const companyId = ((firstCandidate + offset) % 10_000).toString().padStart(4, '0');
    if (!usedIds.has(companyId)) {
      companyRef = services.db.doc(`companies/${companyId}`);
      break;
    }
  }
  if (!companyRef) throw new HttpError(409, 'Se agotaron los ID de cuatro dígitos disponibles.');

  let createdUser;
  let companyCreated = false;
  let profileCreated = false;
  try {
    createdUser = await services.auth.createUser({
      email: adminEmail,
      displayName: adminName,
      password: randomBytes(32).toString('base64url'),
    });

    await companyRef.create({
      companyId: companyRef.id,
      name,
      active: true,
      status: 'active',
      createdAt: services.FieldValue.serverTimestamp(),
      updatedAt: services.FieldValue.serverTimestamp(),
    });
    companyCreated = true;

    await services.auth.setCustomUserClaims(createdUser.uid, {
      role: 'admin',
      active: true,
      companyId: companyRef.id,
    });
    const profileRef = services.db.doc(`users/${createdUser.uid}`);
    await profileRef.create({
      uid: createdUser.uid,
      companyId: companyRef.id,
      name: adminName,
      email: adminEmail,
      department: '',
      role: 'admin',
      active: true,
      createdAt: services.FieldValue.serverTimestamp(),
    });
    profileCreated = true;

    const passwordSetupLink = await services.auth.generatePasswordResetLink(adminEmail);
    await sendEmail(
      adminEmail,
      `Invitación para administrar ${name} en Cenit`,
      [
        `Hola ${adminName},`,
        '',
        `Tu empresa ${name} ya está creada en Cenit. Fuiste designado como su administrador inicial.`,
        'Configura tu contraseña con este enlace:',
        passwordSetupLink,
        '',
        `ID de empresa: ${companyRef.id}`,
        `Accede a Cenit en: ${services.loginUrl}`,
      ].join('\n'),
    );

    return { companyId: companyRef.id, name, status: 'active' };
  } catch (error) {
    const cleanup = [];
    if (createdUser) {
      if (profileCreated) cleanup.push(services.db.doc(`users/${createdUser.uid}`).delete());
      cleanup.push(services.auth.deleteUser(createdUser.uid));
    }
    if (companyCreated) cleanup.push(companyRef.delete());
    const cleanupResults = await Promise.allSettled(cleanup);
    if (cleanupResults.some((result) => result.status === 'rejected')) {
      console.error('Platform company creation rollback was incomplete', {
        companyId: companyRef.id,
        userId: createdUser?.uid,
      });
    }

    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
    if (code === 'auth/email-already-exists') {
      throw new HttpError(409, 'Ya existe una cuenta con ese correo.');
    }
    throw error;
  }
}

async function updateCompany(data, db, FieldValue) {
  const companyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';
  const action = data.action;
  if (!isValidCompanyId(companyId) || !['pause', 'resume', 'delete'].includes(action)) {
    throw new HttpError(400, 'La operación de empresa no es válida.');
  }

  const companyRef = db.doc(`companies/${companyId}`);
  const snapshot = await companyRef.get();
  if (!snapshot.exists) throw new HttpError(404, 'No se encontró la empresa.');
  const currentStatus = responseStatus(snapshot.data());
  if ((action === 'pause' || action === 'delete') && snapshot.get('platformOwner') === true) {
    throw new HttpError(409, 'No se puede pausar ni eliminar la empresa propietaria de la plataforma.');
  }
  if (action === 'resume' && currentStatus === 'deleted') {
    throw new HttpError(409, 'Una empresa eliminada no se puede reactivar.');
  }

  if (action === 'pause') {
    await companyRef.update({
      active: false,
      status: 'paused',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { companyId, status: 'paused' };
  }
  if (action === 'resume') {
    await companyRef.update({
      active: true,
      status: 'active',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { companyId, status: 'active' };
  }

  await companyRef.update({
    active: false,
    status: 'deleted',
    deletedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { companyId, status: 'deleted' };
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });

  try {
    const services = await getFirebaseAdmin();
    await requirePlatformAdmin(request, services.auth, services.db);
    const data = request.body && typeof request.body === 'object' ? request.body : {};
    if (data.action === 'list') {
      const snapshot = await services.db.collection('companies').get();
      const companies = snapshot.docs.map((item) => {
        const company = item.data();
        return {
          companyId: item.id,
          name: typeof company.name === 'string' ? company.name : item.id,
          status: responseStatus(company),
          createdAt: company.createdAt?.toMillis?.() ?? null,
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
      return response.status(200).json({ companies });
    }

    if (data.action === 'create') {
      const origin = request.headers.origin;
      const result = await createCompany(data, {
        ...services,
        loginUrl: new URL('/#/login', origin).toString(),
      });
      return response.status(201).json(result);
    }

    const result = await updateCompany(data, services.db, services.FieldValue);
    return response.status(200).json(result);
  } catch (error) {
    if (error instanceof HttpError) {
      return response.status(error.status).json({ error: error.message });
    }
    console.error('Platform company management request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudo completar la gestión de empresas.' });
  }
}
