import { createHash, timingSafeEqual } from 'node:crypto';
import { getFirebaseAdmin } from '../firebase-admin.js';
import { HttpError } from '../http-error.js';

const CURRENCIES = ['USD', 'COP', 'MXN', 'EUR'];
const METHODS = ['Transferencia', 'Tarjeta', 'Efectivo', 'Yappy', 'Otro'];
const COMPANY_ID_PATTERN = /^(\d{4}|\d{10})$/;

function setCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  response.setHeader('Cache-Control', 'no-store');
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

async function enforceRateLimit(db, FieldValue, request) {
  const forwarded = typeof request.headers['x-forwarded-for'] === 'string'
    ? request.headers['x-forwarded-for'].split(',')[0].trim()
    : '';
  const ipAddress = forwarded || request.socket?.remoteAddress || 'unknown';
  const key = createHash('sha256').update(ipAddress).digest('hex');
  const rateLimitRef = db.doc(`paymentIntakeRateLimits/${key}`);
  const now = Date.now();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(rateLimitRef);
    const previousAttempt = snapshot.get('lastAttemptAt')?.toMillis();
    if (previousAttempt && now - previousAttempt < 60_000) {
      throw new HttpError(429, 'Espera un minuto antes de enviar otro pago.');
    }
    transaction.set(rateLimitRef, { lastAttemptAt: FieldValue.serverTimestamp() });
  });
}

export default async function handler(request, response) {
  setCorsHeaders(response);
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return response.status(405).json({ error: 'Método no permitido.' });
  }

  try {
    const services = await getFirebaseAdmin();
    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const companyId = typeof data.companyId === 'string' ? data.companyId.trim() : '';
    if (!COMPANY_ID_PATTERN.test(companyId)) throw new HttpError(400, 'ID de empresa no válido.');
    const token = typeof data.token === 'string' ? data.token.trim() : '';
    if (!token) throw new HttpError(401, 'Token de integración requerido.');

    const integrationSnapshot = await services.db.doc(`paymentIntegrations/${companyId}`).get();
    if (!integrationSnapshot.exists) {
      throw new HttpError(401, 'La empresa no tiene la integración de pagos configurada.');
    }
    const expectedHash = String(integrationSnapshot.get('tokenHash') ?? '');
    const providedHash = createHash('sha256').update(token).digest('hex');
    const expectedBuffer = Buffer.from(expectedHash, 'hex');
    const providedBuffer = Buffer.from(providedHash, 'hex');
    if (expectedBuffer.length !== providedBuffer.length
      || !timingSafeEqual(expectedBuffer, providedBuffer)) {
      throw new HttpError(401, 'Token de integración no válido.');
    }

    const companySnapshot = await services.db.doc(`companies/${companyId}`).get();
    if (!companySnapshot.exists || companySnapshot.get('active') !== true) {
      throw new HttpError(409, 'La empresa no está activa.');
    }

    await enforceRateLimit(services.db, services.FieldValue, request);

    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      throw new HttpError(400, 'El monto del pago no es válido.');
    }
    const currency = CURRENCIES.includes(data.currency) ? data.currency : 'USD';
    const paidAt = typeof data.paidAt === 'string' ? data.paidAt.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) throw new HttpError(400, 'La fecha del pago no es válida.');
    const method = METHODS.includes(data.method) ? data.method : 'Otro';
    const source = cleanText(data.source, 40) || 'Sistema externo';
    const reportedByName = cleanText(data.reportedByName, 120) || source;

    const companyName = typeof companySnapshot.get('name') === 'string'
      ? companySnapshot.get('name')
      : companyId;
    const paymentRef = services.db.collection('paymentReports').doc();
    await paymentRef.create({
      companyId,
      companyName,
      amount,
      currency,
      paidAt,
      method,
      reference: cleanText(data.reference, 80),
      note: cleanText(data.note, 160),
      receiptName: cleanText(data.receiptName, 255),
      status: 'Pendiente',
      source,
      reportedByUid: '',
      reportedByName,
      createdAt: services.FieldValue.serverTimestamp(),
    });

    return response.status(201).json({ id: paymentRef.id, status: 'Pendiente' });
  } catch (error) {
    if (error instanceof HttpError) {
      return response.status(error.status).json({ error: error.message });
    }
    console.error('Payment intake failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return response.status(503).json({ error: 'No se pudo registrar el pago.' });
  }
}
