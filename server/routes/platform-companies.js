import { randomInt, randomBytes, createHash } from 'node:crypto';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isSameOrigin, isValidEmail } from '../request-guards.js';
import { isValidCompanyId } from '../tenant-auth.js';
import { requirePlatformAdmin } from '../platform-auth.js';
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

    if (data.action === 'payment-token') {
      const companyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';
      if (!isValidCompanyId(companyId)) throw new HttpError(400, 'Selecciona una empresa válida.');
      const companySnapshot = await services.db.doc(`companies/${companyId}`).get();
      if (!companySnapshot.exists) throw new HttpError(404, 'No se encontró la empresa.');
      const token = randomBytes(24).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      await services.db.doc(`paymentIntegrations/${companyId}`).set({
        companyId,
        tokenHash,
        updatedAt: services.FieldValue.serverTimestamp(),
        updatedByUid: platformAdmin.uid,
      });
      return response.status(201).json({ token });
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
        ticketSnapshot,
        userSnapshot,
        assetSnapshot,
        contractSnapshot,
        settingsSnapshot,
        notificationSettingsSnapshot,
        categorySnapshot,
        locationSnapshot,
        errorReportSnapshot,
      ] = await Promise.all([
        companyTickets.get(),
        users.get(),
        assets.get(),
        contracts.get(),
        services.db.doc(`companySettings/${companyId}`).get(),
        services.db.doc(`companyNotificationSettings/${companyId}`).get(),
        services.db.collection(`companies/${companyId}/inventoryCategories`).get(),
        services.db.collection(`companies/${companyId}/inventoryLocations`).get(),
        services.db.collection('errorReports').where('companyId', '==', companyId).get(),
      ]);
      const company = companySnapshot.data();
      const validStatuses = new Set(['abierto', 'progreso', 'revision', 'resuelto', 'anulado']);
      const validPriorities = new Set(['baja', 'media', 'alta', 'critica']);
      const companyTicketsData = ticketSnapshot.docs
        .map((item) => ({ ...item.data(), id: item.id }))
        .filter((ticket) => ticket.companyId === companyId)
        .sort((a, b) => (timestampMillis(b.createdAt) ?? 0) - (timestampMillis(a.createdAt) ?? 0));
      const inventoryCategoryNames = new Map(categorySnapshot.docs.map((item) => [
        item.id,
        typeof item.get('name') === 'string' ? item.get('name') : '',
      ]));
      const inventoryLocationNames = new Map(locationSnapshot.docs.map((item) => [
        item.id,
        typeof item.get('name') === 'string' ? item.get('name') : '',
      ]));
      const companyUsers = userSnapshot.docs
        .filter((item) => item.get('companyId') === companyId)
        .map((item) => {
          const user = item.data();
          return {
            uid: item.id,
            name: typeof user.name === 'string' ? user.name : 'Usuario',
            email: typeof user.email === 'string' ? user.email : '',
            department: typeof user.department === 'string' ? user.department : '',
            role: ['admin', 'agent', 'user'].includes(user.role) ? user.role : 'user',
            active: user.active === true,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
      const primaryAdmin = companyUsers.find((user) => user.role === 'admin' && user.active) ?? null;
      const settings = settingsSnapshot.exists ? settingsSnapshot.data() : {};
      const rawTeams = settings.ticketTeams && typeof settings.ticketTeams === 'object'
        && !Array.isArray(settings.ticketTeams)
        ? settings.ticketTeams
        : {};
      const companyUserIds = new Set(companyUsers.map((user) => user.uid));
      const companyUserNames = new Map(companyUsers.map((user) => [user.uid, user.name]));
      const companyTeamIds = new Set(Object.keys(rawTeams));
      const notificationSnapshot = primaryAdmin
        ? await services.db.collection(`users/${primaryAdmin.uid}/notifications`)
          .where('companyId', '==', companyId)
          .get()
        : null;
      const notificationEvents = new Set(['newTicket', 'newComment', 'assignment', 'statusChange', 'errorReport']);
      const notifications = (notificationSnapshot?.docs ?? [])
        .filter((item) => item.get('companyId') === companyId)
        .map((item) => {
          const notification = item.data();
          return {
            id: item.id,
            eventType: notificationEvents.has(notification.eventType) ? notification.eventType : 'statusChange',
            title: typeof notification.title === 'string' ? notification.title : 'Notificación',
            message: typeof notification.message === 'string' ? notification.message : '',
            read: notification.read === true,
            createdAt: timestampMillis(notification.createdAt),
          };
        })
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
        .slice(0, 30);
      const ticketStatuses = Object.fromEntries([...validStatuses].map((status) => [status, 0]));
      const normalizedTickets = companyTicketsData.map((ticket) => {
        const status = validStatuses.has(ticket.status) ? ticket.status : 'abierto';
        const priority = validPriorities.has(ticket.priority) ? ticket.priority : 'media';
        ticketStatuses[status] += 1;
        return {
          id: ticket.id,
          ticketNumber: typeof ticket.ticketNumber === 'number' ? ticket.ticketNumber : null,
          title: typeof ticket.title === 'string' ? ticket.title : 'Solicitud sin asunto',
          status,
          priority,
          createdBy: typeof ticket.createdBy === 'string' && companyUserIds.has(ticket.createdBy)
            ? ticket.createdBy
            : '',
          createdByName: typeof ticket.createdBy === 'string'
            ? companyUserNames.get(ticket.createdBy) ?? 'Usuario'
            : 'Usuario',
          assignedTo: typeof ticket.assignedTo === 'string' && companyUserIds.has(ticket.assignedTo)
            ? ticket.assignedTo
            : null,
          assignedToIds: Array.isArray(ticket.assignedToIds)
            ? ticket.assignedToIds.filter((uid) => typeof uid === 'string' && companyUserIds.has(uid))
            : [],
          assignedTeamIds: Array.isArray(ticket.assignedTeamIds)
            ? ticket.assignedTeamIds.filter((teamId) => typeof teamId === 'string' && companyTeamIds.has(teamId))
            : [],
          category: typeof ticket.category === 'string' ? ticket.category : '',
          createdAt: timestampMillis(ticket.createdAt),
        };
      });
      const primaryAdminTeamIds = primaryAdmin
        ? Object.entries(rawTeams).flatMap(([teamId, value]) => {
          if (!value || typeof value !== 'object' || Array.isArray(value)
            || !Array.isArray(value.memberIds) || !value.memberIds.includes(primaryAdmin.uid)) return [];
          return [teamId];
        })
        : [];
      const primaryAdminTickets = primaryAdmin
        ? normalizedTickets.filter((ticket) => ticket.createdBy === primaryAdmin.uid
          || ticket.assignedTo === primaryAdmin.uid
          || ticket.assignedToIds.includes(primaryAdmin.uid)
          || ticket.assignedTeamIds.some((teamId) => primaryAdminTeamIds.includes(teamId)))
          .slice(0, 50)
        : [];
      const assetStatuses = new Set(['available', 'assigned', 'maintenance', 'repair', 'retired', 'lost']);
      const companyAssets = assetSnapshot.docs.map((item) => {
        const asset = item.data();
        const specifications = asset.specifications && typeof asset.specifications === 'object'
          && !Array.isArray(asset.specifications)
          ? Object.fromEntries(Object.entries(asset.specifications)
            .filter((entry) => typeof entry[1] === 'string'))
          : {};
        return {
          id: item.id,
          assetTag: typeof asset.assetTag === 'string' ? asset.assetTag : item.id,
          name: typeof asset.name === 'string' ? asset.name : 'Equipo',
          categoryName: typeof asset.categoryName === 'string' && asset.categoryName
            ? asset.categoryName
            : inventoryCategoryNames.get(asset.categoryId) ?? '',
          manufacturer: typeof asset.manufacturer === 'string' ? asset.manufacturer : '',
          model: typeof asset.model === 'string' ? asset.model : '',
          serialNumber: typeof asset.serialNumber === 'string' ? asset.serialNumber : '',
          status: assetStatuses.has(asset.status) ? asset.status : 'available',
          assignedToName: typeof asset.assignedToName === 'string' ? asset.assignedToName : '',
          locationName: typeof asset.locationName === 'string' && asset.locationName
            ? asset.locationName
            : inventoryLocationNames.get(asset.locationId) ?? '',
          purchaseDate: typeof asset.purchaseDate === 'string' ? asset.purchaseDate : '',
          lastMaintenanceDate: typeof asset.lastMaintenanceDate === 'string' ? asset.lastMaintenanceDate : '',
          lastInspectionDate: typeof asset.lastInspectionDate === 'string' ? asset.lastInspectionDate : '',
          notes: typeof asset.notes === 'string' ? asset.notes : '',
          specifications,
          archived: Boolean(asset.archivedAt),
          updatedAt: timestampMillis(asset.updatedAt),
        };
      }).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      const validConditions = new Set(['new', 'good', 'fair', 'damaged']);
      const companyContracts = contractSnapshot.docs.map((item) => {
        const contract = item.data();
        const specifications = contract.specifications && typeof contract.specifications === 'object'
          && !Array.isArray(contract.specifications)
          ? Object.fromEntries(Object.entries(contract.specifications)
            .filter((entry) => typeof entry[1] === 'string'))
          : {};
        return {
          id: item.id,
          contractNumber: typeof contract.contractNumber === 'string' ? contract.contractNumber : item.id,
          assetTag: typeof contract.assetTag === 'string' ? contract.assetTag : '',
          assetName: typeof contract.assetName === 'string' ? contract.assetName : 'Equipo',
          categoryName: typeof contract.categoryName === 'string' ? contract.categoryName : '',
          manufacturer: typeof contract.manufacturer === 'string' ? contract.manufacturer : '',
          model: typeof contract.model === 'string' ? contract.model : '',
          serialNumber: typeof contract.serialNumber === 'string' ? contract.serialNumber : '',
          specifications,
          recipientName: typeof contract.recipientName === 'string' ? contract.recipientName : 'Usuario',
          recipientEmail: typeof contract.recipientEmail === 'string' ? contract.recipientEmail : '',
          recipientDepartment: typeof contract.recipientDepartment === 'string' ? contract.recipientDepartment : '',
          previousRecipientName: typeof contract.previousRecipientName === 'string'
            ? contract.previousRecipientName
            : '',
          deliveredByName: typeof contract.deliveredByName === 'string' ? contract.deliveredByName : '',
          condition: validConditions.has(contract.condition) ? contract.condition : 'good',
          accessories: typeof contract.accessories === 'string' ? contract.accessories : '',
          observations: typeof contract.observations === 'string' ? contract.observations : '',
          clauses: typeof contract.clauses === 'string' ? contract.clauses : '',
          recipientSigned: typeof contract.recipientSignature === 'string' && contract.recipientSignature.length > 0,
          delivererSigned: typeof contract.delivererSignature === 'string' && contract.delivererSignature.length > 0,
          deliveredAt: timestampMillis(contract.deliveredAt),
        };
      }).sort((a, b) => (b.deliveredAt ?? 0) - (a.deliveredAt ?? 0));
      const categoryMap = settings.ticketCategories && typeof settings.ticketCategories === 'object'
        ? settings.ticketCategories
        : {};
      const ticketCategories = Object.entries(categoryMap).map(([name, rawTypes]) => ({
        name,
        types: rawTypes && typeof rawTypes === 'object' && !Array.isArray(rawTypes)
          ? Object.entries(rawTypes).map(([typeName, rawIssues]) => ({
            name: typeName,
            issues: Array.isArray(rawIssues) ? rawIssues.filter((issue) => typeof issue === 'string') : [],
          }))
          : [],
      }));
      const ticketTeams = Object.entries(rawTeams).map(([id, rawTeam]) => {
        const team = rawTeam && typeof rawTeam === 'object' ? rawTeam : {};
        return {
          id,
          name: typeof team.name === 'string' ? team.name : id,
          memberIds: Array.isArray(team.memberIds)
            ? team.memberIds.filter((memberId) => typeof memberId === 'string' && companyUserIds.has(memberId))
            : [],
        };
      });
      const rawRouting = settings.ticketRouting && typeof settings.ticketRouting === 'object'
        ? settings.ticketRouting
        : {};
      const companyTeamNames = new Map(ticketTeams.map((team) => [team.id, team.name]));
      const ticketRouting = Object.entries(rawRouting).flatMap(([category, rawTypes]) => {
        if (!rawTypes || typeof rawTypes !== 'object' || Array.isArray(rawTypes)) return [];
        return Object.entries(rawTypes).flatMap(([type, rawIssues]) => {
          if (!rawIssues || typeof rawIssues !== 'object' || Array.isArray(rawIssues)) return [];
          return Object.entries(rawIssues).flatMap(([issue, rawRule]) => {
            if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) return [];
            const rule = rawRule;
            const teamIds = Array.isArray(rule.teamIds) ? rule.teamIds : [];
            const userIds = Array.isArray(rule.userIds) ? rule.userIds : [];
            return [{
              category,
              type,
              issue,
              teamNames: teamIds
                .filter((id) => typeof id === 'string' && companyTeamNames.has(id))
                .map((id) => companyTeamNames.get(id) ?? 'Equipo'),
              userNames: userIds
                .filter((id) => typeof id === 'string' && companyUserNames.has(id))
                .map((id) => companyUserNames.get(id) ?? 'Usuario'),
            }];
          });
        });
      });
      const rawDepartments = Array.isArray(settings.departments) ? settings.departments : [];
      const errorReports = errorReportSnapshot.docs
        .filter((item) => item.get('companyId') === companyId)
        .sort((a, b) => (timestampMillis(b.get('createdAt')) ?? 0) - (timestampMillis(a.get('createdAt')) ?? 0))
        .slice(0, 20)
        .map((item) => {
          const report = item.data();
          return {
            id: item.id,
            title: typeof report.description === 'string'
              ? report.description.slice(0, 180)
              : 'Reporte sin descripción',
            status: typeof report.reviewStatus === 'string' ? report.reviewStatus : 'pending',
            createdAt: timestampMillis(report.createdAt),
          };
        });
      const activeUsers = companyUsers.filter((user) => user.active).length;
      const assignedAssets = assetSnapshot.docs.filter((item) => item.get('status') === 'assigned').length;
      return response.status(200).json({
        panel: {
          companyId,
          companyName: typeof company.name === 'string' ? company.name : companyId,
          status: responseStatus(company),
          createdAt: timestampMillis(company.createdAt),
          primaryAdmin,
          metrics: {
            tickets: normalizedTickets.length,
            openTickets: ticketStatuses.abierto + ticketStatuses.progreso + ticketStatuses.revision,
            activeUsers,
            assets: assetSnapshot.size,
            assignedAssets,
            contracts: contractSnapshot.size,
            errorReports: errorReportSnapshot.size,
          },
          ticketStatuses,
          tickets: normalizedTickets.slice(0, 50),
          myTickets: primaryAdminTickets,
          users: companyUsers,
          settings: {
            ticketCategories,
            ticketTeams,
            ticketRouting,
            departments: rawDepartments.filter((item) => typeof item === 'string'),
            notificationSettings: notificationSettingsSnapshot.exists
              ? notificationSettingsSnapshot.get('settings') ?? null
              : null,
          },
          assets: companyAssets,
          contracts: companyContracts,
          notifications,
          errorReports,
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
