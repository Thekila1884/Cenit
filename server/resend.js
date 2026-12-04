const recipient = 'soporte@vendedores.site';
const defaultSender = 'Cenit <soporte@vendedores.site>';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function brandedEmailHtml(subject, text, actionUrl, actionLabel) {
  const action = typeof actionUrl === 'string' ? new URL(actionUrl) : null;
  const safeAction = action && ['https:', 'http:'].includes(action.protocol)
    && !action.username && !action.password
    ? action.toString()
    : '';
  return `<!doctype html>
    <html lang="es">
      <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body style="margin:0;padding:24px 12px;background:#f2f5f9;font-family:Arial,Helvetica,sans-serif;color:#1c2b40">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#fff;border:1px solid #e3eaf2;border-radius:14px;overflow:hidden">
          <tr><td style="padding:22px 28px;background:#14243a;color:#fff">
            <div style="font-size:22px;font-weight:800;letter-spacing:.3px">Cenit</div>
            <div style="margin-top:4px;color:#b9c7d9;font-size:11px;letter-spacing:1px;text-transform:uppercase">Gestión de soporte</div>
          </td></tr>
          <tr><td style="padding:28px">
            <h1 style="margin:0 0 18px;color:#14243a;font-size:21px;line-height:1.35">${escapeHtml(subject)}</h1>
            <div style="color:#526176;font-size:14px;line-height:1.7;overflow-wrap:anywhere">${escapeHtml(text).replace(/\r?\n/g, '<br>')}</div>
          </td></tr>
          ${safeAction ? `<tr><td align="center" style="padding:0 24px 26px">
            <a href="${escapeHtml(safeAction)}" style="display:inline-block;padding:13px 22px;border-radius:8px;background:#2563eb;color:#fff;font-size:14px;font-weight:700;text-decoration:none">${escapeHtml(actionLabel || 'Ir a Cenit')}</a>
          </td></tr>` : ''}
          <tr><td style="padding:18px 28px 24px;color:#718096;font-size:11px;text-align:center">Mensaje enviado de forma segura por Cenit.</td></tr>
        </table>
      </body>
    </html>`;
}

export async function sendEmail(to, subject, text, replyTo, idempotencyKey, options = {}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY no está configurada en Vercel.');

  const { html, attachments, actionUrl, actionLabel } = options;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL || defaultSender,
      to: [to],
      subject,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
      html: typeof html === 'string'
        ? html
        : brandedEmailHtml(subject, text, actionUrl, actionLabel),
      ...(Array.isArray(attachments) && attachments.length
        ? {
          attachments: attachments.map(({ filename, contentType, content }) => ({
            filename,
            content,
            content_type: contentType,
          })),
        }
        : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error(`Resend respondió con el estado ${response.status}.`);
}

export async function sendSupportEmail(subject, text, replyTo, options) {
  return sendEmail(recipient, subject, text, replyTo, undefined, options);
}
