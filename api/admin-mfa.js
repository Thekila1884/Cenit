import { getFirebaseAdmin } from '../server/firebase-admin.js';
import { HttpError } from '../server/http-error.js';
import { isRateLimited, isSameOrigin } from '../server/request-guards.js';
import { createAuditLogEntry, newAuditLogRef } from '../server/audit-log.js';
import {
  createTotpUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  matchingTotpStep,
} from '../server/admin-mfa.js';
import { isValidCompanyId } from '../server/tenant-auth.js';

const failedAttemptLimit = 5;
const failedAttemptWindowMs = 5 * 60 * 1000;
const enrollmentLifetimeMs = 10 * 60 * 1000;

async function getAdminContext(request, auth, db, requireRecentAuth = false) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
  if (!match) throw new HttpError(401, 'Inicia sesión para continuar.');

  let claims;
  try {
    claims = await auth.verifyIdToken(match[1]);
  } catch {
    throw new HttpError(401, 'La sesión no es válida. Inicia sesión nuevamente.');
  }

  if (requireRecentAuth) {
    const authTime = claims.auth_time * 1000;
    if (!Number.isFinite(authTime) || Date.now() - authTime > 5 * 60 * 1000
      || authTime > Date.now() + 30_000) {
      throw new HttpError(401, 'Confirma tu contraseña nuevamente para configurar MFA.');
    }
  }

  const [userRecord, profileSnapshot] = await Promise.all([
    auth.getUser(claims.uid),
    db.doc(`users/${claims.uid}`).get(),
  ]);
  if (userRecord.disabled || !userRecord.emailVerified) {
    throw new HttpError(403, 'La cuenta debe estar activa y tener el correo verificado.');
  }
  if (!profileSnapshot.exists) throw new HttpError(403, 'El perfil no está autorizado.');
  const profile = profileSnapshot.data();
  if (profile.uid !== claims.uid || profile.active !== true || profile.role !== 'admin'
    || !isValidCompanyId(profile.companyId)) {
    throw new HttpError(403, 'Solo un administrador activo puede configurar el segundo factor.');
  }

  const companySnapshot = await db.doc(`companies/${profile.companyId}`).get();
  if (!companySnapshot.exists || companySnapshot.get('active') !== true) {
    throw new HttpError(403, 'La empresa no está activa.');
  }
  return { claims, profile, profileRef: profileSnapshot.ref, userRecord };
}

function encryptedFields(secret, key, uid) {
  const encrypted = encryptTotpSecret(secret, key, uid);
  return {
    secretCiphertext: encrypted.ciphertext,
    secretIv: encrypted.iv,
    secretTag: encrypted.tag,
  };
}

function totpFromSnapshot(snapshot, key, uid, prefix = '') {
  return decryptTotpSecret({
    ciphertext: snapshot.get(`${prefix}secretCiphertext`),
    iv: snapshot.get(`${prefix}secretIv`),
    tag: snapshot.get(`${prefix}secretTag`),
  }, key, uid);
}

function recordTotpAttempt(
  transaction,
  factorRef,
  factorSnapshot,
  code,
  key,
  uid,
  FieldValue,
  successFields = {},
) {
  const now = Date.now();
  const lockedUntil = factorSnapshot.get('lockedUntil')?.toMillis?.() ?? 0;
  if (lockedUntil > now) return { status: 'locked' };

  const windowStartedAt = factorSnapshot.get('failedWindowStartedAt')?.toMillis?.() ?? 0;
  const attempts = now - windowStartedAt < failedAttemptWindowMs
    ? Number(factorSnapshot.get('failedAttempts') ?? 0)
    : 0;
  const secret = totpFromSnapshot(factorSnapshot, key, uid);
  const matchedStep = matchingTotpStep(
    secret,
    code,
    now,
    Number(factorSnapshot.get('lastAcceptedStep') ?? -1),
  );

  if (matchedStep === null) {
    const nextAttempts = attempts + 1;
    transaction.update(factorRef, {
      failedAttempts: nextAttempts,
      failedWindowStartedAt: attempts ? factorSnapshot.get('failedWindowStartedAt') : new Date(now),
      ...(nextAttempts >= failedAttemptLimit
        ? { lockedUntil: new Date(now + failedAttemptWindowMs) }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { status: nextAttempts >= failedAttemptLimit ? 'locked' : 'invalid' };
  }

  transaction.update(factorRef, {
    ...successFields,
    lastAcceptedStep: matchedStep,
    failedAttempts: 0,
    failedWindowStartedAt: FieldValue.delete(),
    lockedUntil: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { status: 'verified' };
}

function customTokenClaims(profile, userRecord) {
  const claims = {
    active: true,
    companyId: profile.companyId,
    mfaVerified: true,
    mfaVerifiedAt: Date.now(),
    role: 'admin',
  };
  if (userRecord.customClaims?.platformAdmin === true) claims.platformAdmin = true;
  return claims;
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Método no permitido.' });
  }
  if (!isSameOrigin(request)) return response.status(403).json({ error: 'Origen no permitido.' });
  try {
    const { auth, db, FieldValue } = await getFirebaseAdmin();
    const data = request.body && typeof request.body === 'object' ? request.body : {};
    const action = typeof data.action === 'string' ? data.action : '';
    if (!['start-enrollment', 'complete-enrollment', 'verify'].includes(action)) {
      throw new HttpError(400, 'La acción solicitada no es válida.');
    }
    if (action === 'start-enrollment' && isRateLimited(request, 'admin-mfa-enrollment')) {
      return response.status(429).json({ error: 'Espera un minuto antes de volver a iniciar la configuración.' });
    }
    const context = await getAdminContext(request, auth, db, action === 'start-enrollment');
    const factorRef = db.doc(`adminMfaFactors/${context.claims.uid}`);

    if (action === 'start-enrollment') {
      if (context.profile.mfaEnabled === true) {
        throw new HttpError(409, 'El segundo factor ya está configurado. Contacta al soporte para recuperarlo.');
      }
      const secret = generateTotpSecret();
      const encrypted = encryptedFields(secret, process.env.MFA_ENCRYPTION_KEY, context.claims.uid);
      const companyRef = db.doc(`companies/${context.profile.companyId}`);
      await db.runTransaction(async (transaction) => {
        const [profileSnapshot, companySnapshot, factorSnapshot] = await Promise.all([
          transaction.get(context.profileRef),
          transaction.get(companyRef),
          transaction.get(factorRef),
        ]);
        if (!profileSnapshot.exists || profileSnapshot.get('active') !== true
          || profileSnapshot.get('role') !== 'admin'
          || profileSnapshot.get('companyId') !== context.profile.companyId
          || !companySnapshot.exists || companySnapshot.get('active') !== true) {
          throw new HttpError(403, 'El acceso de administrador ya no está activo.');
        }
        if (profileSnapshot.get('mfaEnabled') === true || factorSnapshot.get('enabled') === true) {
          throw new HttpError(409, 'El segundo factor ya está configurado.');
        }
        transaction.set(factorRef, {
          enabled: false,
          ...encrypted,
          pendingExpiresAt: new Date(Date.now() + enrollmentLifetimeMs),
          failedAttempts: 0,
          lastAcceptedStep: -1,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      });
      return response.status(200).json({
        secret,
        otpauthUri: createTotpUri(secret, context.userRecord.email),
      });
    }

    const code = typeof data.code === 'string' ? data.code.trim() : '';
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Ingresa un código de 6 dígitos.');
    const companyRef = db.doc(`companies/${context.profile.companyId}`);

    if (action === 'complete-enrollment') {
      if (context.profile.mfaEnabled === true) {
        throw new HttpError(409, 'El segundo factor ya está configurado.');
      }
      const auditRef = newAuditLogRef(db);
      const result = await db.runTransaction(async (transaction) => {
        const [profileSnapshot, companySnapshot, factorSnapshot] = await Promise.all([
          transaction.get(context.profileRef),
          transaction.get(companyRef),
          transaction.get(factorRef),
        ]);
        if (!profileSnapshot.exists || profileSnapshot.get('active') !== true
          || profileSnapshot.get('role') !== 'admin'
          || profileSnapshot.get('companyId') !== context.profile.companyId
          || !companySnapshot.exists || companySnapshot.get('active') !== true) {
          throw new HttpError(403, 'El acceso de administrador ya no está activo.');
        }
        if (!factorSnapshot.exists || factorSnapshot.get('enabled') === true
          || (factorSnapshot.get('pendingExpiresAt')?.toMillis?.() ?? 0) < Date.now()) {
          throw new HttpError(410, 'La configuración expiró. Inicia el proceso nuevamente.');
        }
        const attempt = await recordTotpAttempt(
          transaction,
          factorRef,
          factorSnapshot,
          code,
          process.env.MFA_ENCRYPTION_KEY,
          context.claims.uid,
          FieldValue,
          {
            enabled: true,
            pendingExpiresAt: FieldValue.delete(),
          },
        );
        if (attempt.status !== 'verified') return attempt;

        transaction.update(context.profileRef, {
          mfaEnabled: true,
          mfaEnrolledAt: FieldValue.serverTimestamp(),
        });
        transaction.create(auditRef, createAuditLogEntry(FieldValue, {
          actorUid: context.claims.uid,
          companyId: context.profile.companyId,
          action: 'auth.admin_totp_enrolled',
          targetType: 'user',
          targetId: context.claims.uid,
        }));
        return { status: 'verified' };
      });
      if (result.status !== 'verified') {
        const locked = result.status === 'locked';
        throw new HttpError(locked ? 429 : 401, locked
          ? 'Demasiados intentos. Espera cinco minutos antes de volver a intentarlo.'
          : 'El código no es válido. Revisa tu aplicación autenticadora e inténtalo otra vez.');
      }
    } else {
      if (context.profile.mfaEnabled !== true) {
        throw new HttpError(409, 'El segundo factor aún no está configurado.');
      }
      const result = await db.runTransaction(async (transaction) => {
        const [profileSnapshot, companySnapshot, factorSnapshot] = await Promise.all([
          transaction.get(context.profileRef),
          transaction.get(companyRef),
          transaction.get(factorRef),
        ]);
        if (!profileSnapshot.exists || profileSnapshot.get('active') !== true
          || profileSnapshot.get('role') !== 'admin'
          || profileSnapshot.get('companyId') !== context.profile.companyId
          || !companySnapshot.exists || companySnapshot.get('active') !== true) {
          throw new HttpError(403, 'El acceso de administrador ya no está activo.');
        }
        if (!factorSnapshot.exists || factorSnapshot.get('enabled') !== true) {
          throw new HttpError(403, 'La configuración del segundo factor requiere revisión.');
        }
        return recordTotpAttempt(
          transaction,
          factorRef,
          factorSnapshot,
          code,
          process.env.MFA_ENCRYPTION_KEY,
          context.claims.uid,
          FieldValue,
        );
      });
      if (result.status !== 'verified') {
        const locked = result.status === 'locked';
        throw new HttpError(locked ? 429 : 401, locked
          ? 'Demasiados intentos. Espera cinco minutos antes de volver a intentarlo.'
          : 'El código no es válido o ya fue utilizado. Inténtalo con el siguiente código.');
      }
    }

    const token = await auth.createCustomToken(
      context.claims.uid,
      customTokenClaims(context.profile, context.userRecord),
    );
    return response.status(200).json({ customToken: token });
  } catch (error) {
    if (error instanceof HttpError) return response.status(error.status).json({ error: error.message });
    console.error('Admin MFA request failed', {
      errorCode: typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' ? error.code : 'unknown',
    });
    return response.status(503).json({ error: 'No se pudo completar la verificación MFA.' });
  }
}
