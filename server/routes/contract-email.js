import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';
import { requirePlatformAdmin } from '../platform-auth.js';
import { isSameOrigin, isValidEmail } from '../request-guards.js';
import { sendEmail } from '../resend.js';

function formatDate(value) {
  if (typeof value !== 'string' || !value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatMoney(amount, currency = 'USD') {
  try {
    return new Intl.NumberFormat('es-PA', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(amount) || 0);
  } catch {
    return `$${(Number(amount) || 0).toFixed(2)}`;
  }
}

async function resolveClientEmail(db, contract) {
  if (typeof contract.clientEmail === 'string' && contract.clientEmail) return contract.clientEmail;
  const snapshot = await db.collection('users').where('companyId', '==', contract.companyId).get();
  const candidates = snapshot.docs
    .map((item) => item.data())
    .filter((user) => user.active === true && typeof user.email === 'string' && isValidEmail(user.email));
  const admin = candidates.find((user) => user.role === 'admin');
  return (admin ?? candidates[0])?.email ?? '';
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
    const contractId = typeof data.contractId === 'string' ? data.contractId.trim() : '';
    if (!contractId || contractId.length > 128) throw new HttpError(400, 'Contrato no válido.');

    const contractRef = services.db.doc(`serviceContracts/${contractId}`);
    const contractSnapshot = await contractRef.get();
    if (!contractSnapshot.exists) throw new HttpError(404, 'No se encontró el contrato.');
    const contract = contractSnapshot.data();

    const clientEmail = await resolveClientEmail(services.db, contract);
    if (!isValidEmail(clientEmail)) {
      throw new HttpError(409, 'El cliente no tiene un correo válido. Indica uno en el contrato.');
    }

    const invoiceSnapshot = await services.db.collection('contractInvoices')
      .where('contractId', '==', contractId)
      .get();
    const pendingInvoices = invoiceSnapshot.docs
      .map((item) => item.data())
      .filter((invoice) => invoice.status === 'Pendiente' || invoice.status === 'Vencida');

    let actionUrl = '';
    try {
      actionUrl = new URL('/#/my-contracts', request.headers.origin).toString();
    } catch {
      actionUrl = '';
    }

    const lines = [
      `Hola,`,
      '',
      `Te compartimos el contrato de servicio registrado a nombre de ${contract.companyName ?? contract.companyId}.`,
      '',
      `Contrato: ${contract.title ?? 'Sin título'}`,
      `Servicio: ${contract.app ?? 'Cenit'}`,
      `Monto: ${formatMoney(contract.amount, contract.currency)} · ${contract.billingCycle === 'Anual' ? 'anual' : 'mensual'}`,
      `Vigencia: ${formatDate(contract.startDate)}${contract.endDate ? ` al ${formatDate(contract.endDate)}` : ' en adelante'}`,
      `Estado: ${contract.status ?? 'Borrador'}`,
    ];
    if (contract.description) lines.push('', contract.description);
    if (contract.clauses) lines.push('', 'Condiciones:', contract.clauses);
    if (pendingInvoices.length) {
      lines.push('', 'Facturas pendientes:');
      pendingInvoices.forEach((invoice) => {
        lines.push(`- ${invoice.invoiceNumber} · período ${invoice.period} · ${formatMoney(invoice.amount, invoice.currency)} · vence ${formatDate(invoice.dueDate)}`);
      });
    }
    if (actionUrl) {
      lines.push('', 'Puedes consultar el contrato y sus facturas desde tu portal:', actionUrl);
    }
    lines.push('', 'Atentamente,', 'Vendors, S.A.');

    await sendEmail(
      clientEmail,
      `Contrato de servicio · ${contract.title ?? 'Cenit'}`,
      lines.join('\n'),
      'soporte@vendedores.site',
      `contract-${contractId}-${Date.now()}`,
      { actionUrl, actionLabel: 'Ver mis contratos' },
    );

    await contractRef.update({
      sentAt: services.FieldValue.serverTimestamp(),
      sentTo: clientEmail,
      status: contract.status === 'Borrador' ? 'Enviado' : contract.status,
      updatedAt: services.FieldValue.serverTimestamp(),
    });

    return response.status(200).json({ sent: true, to: clientEmail });
  } catch (error) {
    if (error instanceof HttpError) {
      return response.status(error.status).json({ error: error.message });
    }
    console.error('Contract email failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudo enviar el contrato por correo.' });
  }
}
