import { createHash, randomBytes } from 'node:crypto';
import { sendSupportEmail } from '../resend.js';
import { notifyCompanyRecipients } from '../company-notifications.js';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { isRateLimited, isSameOrigin, isValidEmail } from '../request-guards.js';
import { hasAuthorizationHeader, isValidCompanyId, requireTenantUser } from '../tenant-auth.js';

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });
  if (isRateLimited(request, 'error-report')) {
    return response.status(429).json({ error: 'Espera un minuto antes de enviar otro reporte.' });
  }

  const data = request.body && typeof request.body === 'object' ? request.body : {};
  const description = typeof data.description === 'string' ? data.description.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const route = typeof data.route === 'string' ? data.route.slice(0, 120) : '';
  const requestedCompanyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';

  if (data.website) return response.status(400).json({ error: 'No se pudo procesar el reporte.' });
  if (!description || description.length > 2000 || !isValidCompanyId(requestedCompanyId)) {
    return response.status(400).json({ error: 'Verifica la descripción del error.' });
  }
  if (email && !isValidEmail(email)) return response.status(400).json({ error: 'Verifica el correo de contacto.' });

  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const reporter = hasAuthorizationHeader(request)
      ? await requireTenantUser(request, auth, db)
      : null;
    if (reporter && reporter.companyId !== requestedCompanyId) {
      throw new HttpError(403, 'El reporte no corresponde a la empresa de tu perfil.');
    }

    const companyId = reporter?.companyId ?? requestedCompanyId;
    const companySnapshot = await db.doc(`companies/${companyId}`).get();
    if (!companySnapshot.exists || companySnapshot.get('active') !== true) {
      throw new HttpError(400, 'Verifica el ID de empresa.');
    }
    const companyName = typeof companySnapshot.get('name') === 'string'
      ? companySnapshot.get('name')
      : companyId;
    const attachmentUploadToken = !reporter && data.attachmentsRequested === true
      ? randomBytes(32).toString('hex')
      : undefined;

    const reportRef = db.collection('errorReports').doc();
    await reportRef.set({
      description,
      reporterEmail: email || reporter?.email || null,
      reporterUid: reporter?.uid ?? null,
      companyId,
      route,
      createdAt: FieldValue.serverTimestamp(),
      emailStatus: 'sending',
      reviewStatus: 'pending',
      ...(attachmentUploadToken ? {
        attachmentUploadTokenHash: createHash('sha256').update(attachmentUploadToken).digest('hex'),
        attachmentUploadExpiresAt: Date.now() + 30 * 60 * 1000,
      } : {}),
    });

    let sent = false;
    try {
      await sendSupportEmail(
        'Nuevo reporte de error en Cenit',
        [
          'Se recibió un nuevo reporte de error en Cenit.',
          '',
          `Reporte: ${reportRef.id}`,
          `Empresa: ${companyName} (${companyId})`,
          `Correo de contacto: ${email || reporter?.email || 'No indicado'}`,
          `Pantalla: ${route || 'No especificada'}`,
          '',
          'Descripción:',
          description,
        ].join('\n'),
        undefined,
        {
          actionUrl: new URL('/#/home', request.headers.origin).toString(),
          actionLabel: 'Ir a Cenit',
        },
      );
      sent = true;
    } catch (error) {
      console.error('Vercel error-report email failed', {
        reportId: reportRef.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }

    await reportRef.update({ emailStatus: sent ? 'sent' : 'failed' });
    let notificationsSent = true;
    try {
      await notifyCompanyRecipients(
        { db, FieldValue },
        {
          companyId,
          eventType: 'errorReport',
          eventId: reportRef.id,
          title: 'Nuevo reporte de error',
          message: 'Se recibió un nuevo reporte de error.',
          relatedRecordId: reportRef.id,
          applicationOrigin: request.headers.origin,
          companyName,
          emailDetails: [
            { label: 'Reporte', value: reportRef.id },
            { label: 'Empresa', value: `${companyName} (${companyId})` },
            { label: 'Correo de contacto', value: email || reporter?.email || 'No indicado' },
            { label: 'Pantalla', value: route || 'No especificada' },
            { label: 'Descripción', value: description },
          ],
        },
      );
    } catch (error) {
      notificationsSent = false;
      console.error('Vercel error-report notification failed', {
        reportId: reportRef.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
    return response.status(200).json({
      saved: true,
      sent,
      notificationsSent,
      reportId: reportRef.id,
      ...(attachmentUploadToken ? { uploadToken: attachmentUploadToken } : {}),
      ...(sent ? {} : { message: 'El reporte se guardó, pero no se pudo enviar el correo.' }),
    });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Vercel error-report request failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudo guardar el reporte ahora.' });
  }
}
