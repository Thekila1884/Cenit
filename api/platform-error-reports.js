import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isSameOrigin } from '../server/request-guards.js';
import { isValidCompanyId } from '../server/tenant-auth.js';
import { requirePlatformAdmin } from '../server/platform-auth.js';
import { isValidErrorReportAttachment } from '../server/error-report-attachments.js';

function serializeReport(snapshot, companyNames) {
  const report = snapshot.data();
  const attachments = report.attachments ?? [];
  if (!isValidCompanyId(report.companyId)
    || typeof report.description !== 'string'
    || (report.solution !== undefined && (typeof report.solution !== 'string' || report.solution.length > 2000))
    || !Array.isArray(attachments)
    || attachments.length > 5
    || attachments.some((attachment) => !isValidErrorReportAttachment(attachment, report.companyId, snapshot.id))
    || (report.reporterEmail !== null && typeof report.reporterEmail !== 'string')
    || (report.reporterUid !== null && typeof report.reporterUid !== 'string')
    || typeof report.route !== 'string'
    || !['sending', 'sent', 'failed'].includes(report.emailStatus)
    || !['pending', 'reviewed'].includes(report.reviewStatus)) {
    throw new Error(`Error report ${snapshot.id} has invalid data.`);
  }

  return {
    id: snapshot.id,
    companyId: report.companyId,
    companyName: companyNames.get(report.companyId) ?? report.companyId,
    description: report.description,
    solution: report.solution ?? '',
    attachments: attachments.map(({ path, name, contentType, size }) => ({
      path,
      name,
      contentType,
      size,
    })),
    reporterEmail: report.reporterEmail,
    reporterUid: report.reporterUid,
    route: report.route,
    createdAt: typeof report.createdAt?.toMillis === 'function' ? report.createdAt.toMillis() : null,
    emailStatus: report.emailStatus,
    reviewStatus: report.reviewStatus,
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
    const services = await getFirebaseAdmin();
    await requirePlatformAdmin(request, services.auth, services.db);
    const data = request.body && typeof request.body === 'object' ? request.body : {};

    if (data.action === 'list') {
      const [reportsSnapshot, companiesSnapshot] = await Promise.all([
        services.db.collection('errorReports').orderBy('createdAt', 'desc').get(),
        services.db.collection('companies').get(),
      ]);
      const companyNames = new Map(companiesSnapshot.docs.map((company) => [
        company.id,
        typeof company.get('name') === 'string' ? company.get('name') : company.id,
      ]));
      const reports = reportsSnapshot.docs.map((report) => serializeReport(report, companyNames));
      return response.status(200).json({ reports });
    }

    if (data.action === 'review') {
      if (typeof data.reportId !== 'string'
        || !/^[A-Za-z0-9_-]{1,128}$/.test(data.reportId)
        || (data.reviewStatus !== 'pending' && data.reviewStatus !== 'reviewed')) {
        throw new HttpError(400, 'El reporte o su estado no son válidos.');
      }
      const reportRef = services.db.collection('errorReports').doc(data.reportId);
      const report = await reportRef.get();
      if (!report.exists) throw new HttpError(404, 'No se encontró el reporte.');
      await reportRef.update({ reviewStatus: data.reviewStatus });
      return response.status(200).json({ updated: true });
    }

    if (data.action === 'solution') {
      if (typeof data.reportId !== 'string'
        || !/^[A-Za-z0-9_-]{1,128}$/.test(data.reportId)
        || typeof data.solution !== 'string'
        || data.solution.length > 2000) {
        throw new HttpError(400, 'El reporte o el detalle de solución no son válidos.');
      }
      const reportRef = services.db.collection('errorReports').doc(data.reportId);
      const report = await reportRef.get();
      if (!report.exists) throw new HttpError(404, 'No se encontró el reporte.');
      await reportRef.update({ solution: data.solution.trim() });
      return response.status(200).json({ updated: true });
    }

    throw new HttpError(400, 'La operación de reportes no es válida.');
  } catch (error) {
    if (error instanceof HttpError) {
      return response.status(error.status).json({ error: error.message });
    }
    console.error('Platform error reports request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudieron cargar o actualizar los reportes de errores.' });
  }
}
