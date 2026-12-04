import { randomInt, randomBytes } from 'node:crypto';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isSameOrigin, isValidEmail } from '../request-guards.js';
import { isValidCompanyId } from '../tenant-auth.js';
import { PLATFORM_COMPANY_ID, requirePlatformAdmin } from '../platform-auth.js';
import { sendEmail } from '../resend.js';
import {
  buildPlatformNotificationTestEmail,
  isNotificationTestEvent,
  parseNotificationTestAttachments,
} from '../platform-notification-test.js';

function responseStatus(company) {
  if (company.status === 'deleted') return 'deleted';
  return company.active === true ? 'active' : 'paused';
}

function timestampMillis(value) {
  return typeof value?.toMillis === 'function' ? value.toMillis() : null;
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
      undefined,
      undefined,
      { actionUrl: passwordSetupLink, actionLabel: 'Configurar contraseña' },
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
    const platformAdmin = await requirePlatformAdmin(request, services.auth, services.db);
    const data = request.body && typeof request.body === 'object' ? request.body : {};
    if (data.action === 'test-notification') {
      const companyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';
      if (!isValidCompanyId(companyId) || !isNotificationTestEvent(data.eventType)) {
        throw new HttpError(400, 'Selecciona una empresa y un tipo de notificación válidos.');
      }

      const recipient = typeof platformAdmin.email === 'string'
        ? platformAdmin.email.trim().toLowerCase()
        : '';
      if (!isValidEmail(recipient)) {
        throw new HttpError(403, 'La cuenta de plataforma no tiene un correo válido para recibir la prueba.');
      }
      const companySnapshot = await services.db.doc(`companies/${companyId}`).get();
      if (!companySnapshot.exists) throw new HttpError(404, 'No se encontró la empresa seleccionada.');
      if (companySnapshot.get('active') !== true) {
        throw new HttpError(409, 'Solo puedes probar notificaciones de una empresa activa.');
      }

      let attachments;
      try {
        attachments = parseNotificationTestAttachments(data.attachments);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Los adjuntos no son válidos.');
      }
      const companyName = typeof companySnapshot.get('name') === 'string'
        ? companySnapshot.get('name')
        : companyId;
      const email = buildPlatformNotificationTestEmail({
        eventType: data.eventType,
        companyName,
        companyId,
        recipient,
        applicationOrigin: request.headers.origin,
        attachments,
      });
      await sendEmail(
        recipient,
        email.subject,
        email.text,
        undefined,
        undefined,
        { html: email.html, attachments },
      );
      return response.status(200).json({ sent: true, recipient, eventType: data.eventType });
    }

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

    if (data.action === 'panel') {
      const companyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';
      if (!isValidCompanyId(companyId)) throw new HttpError(400, 'Selecciona una empresa válida.');

      const companySnapshot = await services.db.doc(`companies/${companyId}`).get();
      if (!companySnapshot.exists) throw new HttpError(404, 'No se encontró la empresa.');
      const tickets = services.db.collection('tickets');
      const companyTickets = tickets.where('companyId', '==', companyId);
      const users = services.db.collection('users').where('companyId', '==', companyId);
      const assets = services.db.collection(`companies/${companyId}/inventoryAssets`);
      const contracts = services.db.collection(`companies/${companyId}/equipmentContracts`);
      const [
        ticketCount,
        openTicketCount,
        activeUserCount,
        assetCount,
        assignedAssetCount,
        contractCount,
        recentTickets,
      ] = await Promise.all([
        companyTickets.count().get(),
        companyTickets.where('status', 'in', ['abierto', 'progreso', 'revision']).count().get(),
        users.where('active', '==', true).count().get(),
        assets.count().get(),
        assets.where('status', '==', 'assigned').count().get(),
        contracts.count().get(),
        companyTickets.orderBy('createdAt', 'desc').limit(8).get(),
      ]);
      const company = companySnapshot.data();
      const validStatuses = new Set(['abierto', 'progreso', 'revision', 'resuelto', 'anulado']);
      const validPriorities = new Set(['baja', 'media', 'alta', 'critica']);
      return response.status(200).json({
        panel: {
          companyId,
          companyName: typeof company.name === 'string' ? company.name : companyId,
          status: responseStatus(company),
          metrics: {
            tickets: ticketCount.data().count,
            openTickets: openTicketCount.data().count,
            activeUsers: activeUserCount.data().count,
            assets: assetCount.data().count,
            assignedAssets: assignedAssetCount.data().count,
            contracts: contractCount.data().count,
          },
          recentTickets: recentTickets.docs.map((item) => {
            const ticket = item.data();
            return {
              id: item.id,
              ticketNumber: typeof ticket.ticketNumber === 'number' ? ticket.ticketNumber : null,
              title: typeof ticket.title === 'string' ? ticket.title : 'Solicitud sin asunto',
              status: validStatuses.has(ticket.status) ? ticket.status : 'abierto',
              priority: validPriorities.has(ticket.priority) ? ticket.priority : 'media',
              createdByName: typeof ticket.createdByName === 'string' ? ticket.createdByName : 'Usuario',
              createdAt: timestampMillis(ticket.createdAt),
            };
          }),
        },
      });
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
