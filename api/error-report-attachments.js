import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { getSupabaseStorage } from '../server/supabase-storage.js';
import { isValidCompanyId, requireTenantUser } from '../server/tenant-auth.js';
import { requirePlatformAdmin } from '../server/platform-auth.js';
import {
  ERROR_REPORT_ATTACHMENT_CONTENT_TYPES,
  MAX_ERROR_REPORT_ATTACHMENTS,
  MAX_ERROR_REPORT_ATTACHMENT_SIZE,
  errorReportAttachmentPath,
  isSafeErrorReportSegment,
  isValidErrorReportAttachment,
} from '../server/error-report-attachments.js';

function reportAttachments(snapshot) {
  const attachments = snapshot.get('attachments') ?? [];
  const companyId = snapshot.get('companyId');
  if (!isValidCompanyId(companyId) || !Array.isArray(attachments) || attachments.length > MAX_ERROR_REPORT_ATTACHMENTS
    || attachments.some((attachment) => !isValidErrorReportAttachment(
      attachment,
      companyId,
      snapshot.id,
    ))) {
    throw new Error(`Error report ${snapshot.id} has invalid attachment metadata.`);
  }
  return attachments;
}

function validateFiles(files, existingCount) {
  if (!Array.isArray(files) || files.length < 1 || files.length > MAX_ERROR_REPORT_ATTACHMENTS
    || existingCount + files.length > MAX_ERROR_REPORT_ATTACHMENTS) {
    throw new HttpError(400, `Puedes adjuntar hasta ${MAX_ERROR_REPORT_ATTACHMENTS} archivos por reporte.`);
  }
  for (const file of files) {
    if (!file || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255
      || !Number.isInteger(file.size) || file.size < 1 || file.size > MAX_ERROR_REPORT_ATTACHMENT_SIZE
      || !ERROR_REPORT_ATTACHMENT_CONTENT_TYPES.has(file.contentType)) {
      throw new HttpError(400, 'El nombre, tamaño o tipo de uno de los archivos no está permitido.');
    }
  }
}

function isSafeBatchId(value) {
  return isSafeErrorReportSegment(value) && value.length <= 120;
}

function normalizeAttachments(attachments, companyId, reportId, uid, batchId) {
  if (!Array.isArray(attachments) || attachments.length < 1 || attachments.length > MAX_ERROR_REPORT_ATTACHMENTS) {
    throw new HttpError(400, 'La lista de adjuntos no es válida.');
  }
  return attachments.map((attachment, index) => {
    const expectedPath = errorReportAttachmentPath(companyId, reportId, uid, `${batchId}-${index}`);
    if (!isValidErrorReportAttachment(attachment, companyId, reportId)
      || attachment.path !== expectedPath) {
      throw new HttpError(400, 'Los datos de uno de los archivos no son válidos.');
    }
    return {
      path: attachment.path,
      name: attachment.name,
      contentType: attachment.contentType,
      size: attachment.size,
    };
  });
}

async function getAuthorizedReport(request, data, services) {
  const reportId = typeof data.reportId === 'string' ? data.reportId : '';
  if (!isSafeErrorReportSegment(reportId)) throw new HttpError(400, 'El reporte no es válido.');

  const user = await requireTenantUser(request, services.auth, services.db);
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Solo un administrador puede gestionar archivos de reportes de errores.');
  }
  const account = await services.auth.getUser(user.uid);
  if (account.disabled) throw new HttpError(403, 'La cuenta está desactivada.');

  const ref = services.db.doc(`errorReports/${reportId}`);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpError(404, 'No se encontró el reporte.');
  const companyId = snapshot.get('companyId');
  if (companyId !== user.companyId) {
    await requirePlatformAdmin(request, services.auth, services.db);
  }
  reportAttachments(snapshot);
  return { ref, snapshot, user };
}

async function createUploads(data, report, storage) {
  const { snapshot, user } = report;
  const batchId = typeof data.batchId === 'string' ? data.batchId : '';
  if (!isSafeBatchId(batchId)) throw new HttpError(400, 'La carga de archivos no es válida.');
  validateFiles(data.files, reportAttachments(snapshot).length);

  const uploads = [];
  for (const [index, file] of data.files.entries()) {
    const path = errorReportAttachmentPath(
      snapshot.get('companyId'),
      snapshot.id,
      user.uid,
      `${batchId}-${index}`,
    );
    const { data: signedUpload, error } = await storage.createSignedUploadUrl(path, { upsert: false });
    if (error || !signedUpload?.token) {
      throw new Error(`Supabase no pudo preparar la carga${error?.statusCode ? ` (${error.statusCode})` : ''}.`);
    }
    uploads.push({ path, token: signedUpload.token });
  }
  return { uploads };
}

async function saveAttachments(data, report, db) {
  const { ref, snapshot, user } = report;
  const batchId = typeof data.batchId === 'string' ? data.batchId : '';
  if (!isSafeBatchId(batchId)) throw new HttpError(400, 'La carga de archivos no es válida.');
  const attachments = normalizeAttachments(
    data.attachments,
    snapshot.get('companyId'),
    snapshot.id,
    user.uid,
    batchId,
  );

  await db.runTransaction(async (transaction) => {
    const latest = await transaction.get(ref);
    if (!latest.exists || latest.get('companyId') !== snapshot.get('companyId')) {
      throw new HttpError(404, 'No se encontró el reporte.');
    }
    const existing = reportAttachments(latest);
    if (existing.length + attachments.length > MAX_ERROR_REPORT_ATTACHMENTS
      || attachments.some((attachment) => existing.some((item) => item.path === attachment.path))) {
      throw new HttpError(409, 'El reporte cambió mientras se adjuntaban los archivos. Actualiza la página e inténtalo de nuevo.');
    }
    transaction.update(ref, { attachments: [...existing, ...attachments] });
  });
  return { attachments };
}

async function deleteUploads(data, report, storage) {
  const { snapshot, user } = report;
  const batchId = typeof data.batchId === 'string' ? data.batchId : '';
  const paths = data.paths;
  if (!isSafeBatchId(batchId) || !Array.isArray(paths)
    || paths.length < 1 || paths.length > MAX_ERROR_REPORT_ATTACHMENTS) {
    throw new HttpError(400, 'La solicitud de limpieza no es válida.');
  }
  const expectedPaths = paths.map((path, index) => errorReportAttachmentPath(
    snapshot.get('companyId'),
    snapshot.id,
    user.uid,
    `${batchId}-${index}`,
  ));
  if (paths.some((path, index) => path !== expectedPaths[index])
    || reportAttachments(snapshot).some((attachment) => paths.includes(attachment.path))) {
    throw new HttpError(409, 'No se pueden eliminar archivos guardados en el reporte.');
  }
  const { error } = await storage.remove(paths);
  if (error) throw new Error(`Supabase no pudo limpiar los archivos (${error.statusCode ?? 'unknown'}).`);
  return { deleted: true };
}

async function createDownload(data, report, storage) {
  const path = typeof data.path === 'string' ? data.path : '';
  if (!path) throw new HttpError(400, 'El archivo solicitado no es válido.');
  const attachment = reportAttachments(report.snapshot).find((item) => item.path === path);
  if (!attachment) throw new HttpError(403, 'No tienes acceso a este archivo.');

  const { data: signedDownload, error } = await storage.createSignedUrl(
    path,
    60,
    data.download === true ? { download: attachment.name } : undefined,
  );
  if (error || !signedDownload?.signedUrl) {
    throw new Error(`Supabase no pudo preparar la descarga${error?.statusCode ? ` (${error.statusCode})` : ''}.`);
  }
  return { signedUrl: signedDownload.signedUrl };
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
    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const report = await getAuthorizedReport(request, data, services);

    if (data.action === 'save-attachments') {
      return response.status(200).json(await saveAttachments(data, report, services.db));
    }

    const { storage } = getSupabaseStorage();
    if (data.action === 'create-upload') {
      return response.status(200).json(await createUploads(data, report, storage));
    }
    if (data.action === 'delete-uploads') {
      return response.status(200).json(await deleteUploads(data, report, storage));
    }
    if (data.action === 'create-download') {
      return response.status(200).json(await createDownload(data, report, storage));
    }
    throw new HttpError(400, 'La operación de archivos no es válida.');
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Error report attachment request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
      statusCode: typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode : undefined,
    });
    return response.status(503).json({ error: 'No se pudo completar la operación del archivo.' });
  }
}
