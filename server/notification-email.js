const maxEmailAttachmentBytes = 10 * 1024 * 1024;
const maxTicketAttachmentBytes = 20 * 1024 * 1024;
const allowedAttachmentTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/rtf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
]);

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeFilename(filename) {
  return filename.replace(/[\\/\u0000-\u001f\u007f"]/g, '_').slice(0, 180);
}

export function notificationActionUrl(applicationOrigin, eventType, role) {
  if (typeof applicationOrigin !== 'string') return '';
  let origin;
  try {
    origin = new URL(applicationOrigin);
  } catch {
    return '';
  }
  if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password) return '';

  let route = '/login';
  if (eventType === 'errorReport') {
    if (role === 'admin') route = '/admin/error-reports';
    else route = '/home';
  } else if (role === 'user') {
    route = '/tickets/mine';
  } else if (role === 'admin' || role === 'agent') {
    route = '/tickets/all';
  }
  return new URL(`/#${route}`, origin).toString();
}

export function buildNotificationEmail({
  title,
  message,
  companyName,
  details = [],
  actionUrl,
  actionLabel = 'Ir a Cenit',
  attachments = [],
  skippedAttachments = [],
}) {
  const safeDetails = details.filter((detail) => (
    detail && typeof detail.label === 'string'
    && typeof detail.value === 'string' && detail.value.trim()
  ));
  const textParts = [
    title,
    message,
    '',
    ...safeDetails.map(({ label, value }) => `${label}: ${value}`),
  ];
  if (attachments.length) {
    textParts.push('', 'Archivos adjuntos:', ...attachments.map(({ filename, size }) => (
      `- ${filename} (${formatBytes(size)})`
    )));
  }
  if (skippedAttachments.length) {
    textParts.push(
      '',
      `Algunos archivos no se adjuntaron por el límite de tamaño del correo: ${skippedAttachments.join(', ')}.`,
      'Puedes consultarlos desde Cenit.',
    );
  }
  if (actionUrl) textParts.push('', `${actionLabel}: ${actionUrl}`);
  textParts.push('', 'Este es un mensaje automático de Cenit.');

  const detailsHtml = safeDetails.map(({ label, value }) => `
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e8edf3;color:#65748b;font-size:13px;width:34%;vertical-align:top">${escapeHtml(label)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e8edf3;color:#1c2b40;font-size:13px;line-height:1.5;overflow-wrap:anywhere">${escapeHtml(value)}</td>
    </tr>`).join('');
  const attachmentHtml = attachments.length
    ? `<div style="margin-top:22px;padding:16px;border:1px solid #e3eaf2;border-radius:10px;background:#f7f9fc">
        <strong style="display:block;margin-bottom:8px;color:#1c2b40;font-size:13px">Archivos adjuntos</strong>
        <ul style="margin:0;padding-left:18px;color:#45546a;font-size:13px;line-height:1.7">
          ${attachments.map(({ filename, size }) => `<li>${escapeHtml(filename)} <span style="color:#718096">(${formatBytes(size)})</span></li>`).join('')}
        </ul>
      </div>`
    : '';
  const skippedHtml = skippedAttachments.length
    ? `<p style="margin:14px 0 0;padding:12px;border-radius:8px;background:#fff7e6;color:#805b16;font-size:12px;line-height:1.5">
        No se adjuntaron estos archivos porque exceden el límite seguro del correo:
        <strong>${skippedAttachments.map(escapeHtml).join(', ')}</strong>. Puedes abrirlos desde Cenit.
      </p>`
    : '';
  const actionHtml = actionUrl
    ? `<tr><td align="center" style="padding:26px 24px 8px">
        <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:13px 22px;border-radius:8px;background:#2563eb;color:#fff;font-size:14px;font-weight:700;text-decoration:none">${escapeHtml(actionLabel)}</a>
      </td></tr>`
    : '';
  const html = `<!doctype html>
    <html lang="es">
      <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body style="margin:0;padding:24px 12px;background:#f2f5f9;font-family:Arial,Helvetica,sans-serif;color:#1c2b40">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(message)}</div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e3eaf2;border-radius:14px;overflow:hidden">
          <tr><td style="padding:22px 28px;background:#14243a;color:#fff">
            <div style="font-size:22px;font-weight:800;letter-spacing:.3px">Cenit</div>
            <div style="margin-top:4px;color:#b9c7d9;font-size:11px;letter-spacing:1px;text-transform:uppercase">Gestión de soporte</div>
          </td></tr>
          <tr><td style="padding:28px 28px 8px">
            <p style="margin:0 0 8px;color:#2563eb;font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase">Notificación de Cenit</p>
            <h1 style="margin:0;color:#14243a;font-size:22px;line-height:1.35">${escapeHtml(title)}</h1>
            <p style="margin:14px 0 0;color:#526176;font-size:14px;line-height:1.65;white-space:pre-line">${escapeHtml(message)}</p>
            ${detailsHtml ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;border:1px solid #e8edf3;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden">${detailsHtml}</table>` : ''}
            ${attachmentHtml}
            ${skippedHtml}
          </td></tr>
          ${actionHtml}
          <tr><td style="padding:18px 28px 24px;color:#718096;font-size:11px;line-height:1.6;text-align:center">
            ${companyName ? `Notificación para ${escapeHtml(companyName)} · ` : ''}Este mensaje fue generado automáticamente por Cenit.
          </td></tr>
        </table>
      </body>
    </html>`;

  return { html, text: textParts.join('\n') };
}

export async function prepareNotificationAttachments(storage, attachments, expectedPaths) {
  if (!Array.isArray(attachments) || !Array.isArray(expectedPaths)
    || attachments.length !== expectedPaths.length || attachments.length > 5) {
    throw new Error('La lista de adjuntos de la notificación no es válida.');
  }

  const prepared = [];
  const skipped = [];
  let totalBytes = 0;
  for (const [index, attachment] of attachments.entries()) {
    if (!attachment || attachment.path !== expectedPaths[index]
      || typeof attachment.name !== 'string' || !attachment.name.trim() || attachment.name.length > 255
      || !Number.isInteger(attachment.size) || attachment.size < 1
      || attachment.size > maxTicketAttachmentBytes
      || !allowedAttachmentTypes.has(attachment.contentType)) {
      throw new Error('Los datos de un adjunto de la notificación no son válidos.');
    }

    if (attachment.size > maxEmailAttachmentBytes
      || totalBytes + attachment.size > maxEmailAttachmentBytes) {
      skipped.push(attachment.name);
      continue;
    }

    const { data, error } = await storage.download(attachment.path);
    if (error || !data || typeof data.arrayBuffer !== 'function') {
      throw new Error(`No se pudo recuperar el adjunto "${attachment.name}" para el correo.`);
    }
    const content = Buffer.from(await data.arrayBuffer());
    if (content.length !== attachment.size) {
      throw new Error(`El tamaño del adjunto "${attachment.name}" no coincide con sus datos.`);
    }
    prepared.push({
      filename: safeFilename(attachment.name),
      contentType: attachment.contentType,
      content: content.toString('base64'),
      size: content.length,
    });
    totalBytes += content.length;
  }
  return { attachments: prepared, skippedAttachments: skipped };
}
