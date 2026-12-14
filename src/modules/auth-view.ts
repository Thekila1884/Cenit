import { escapeHtml } from './escape-html';

export function renderLoginView(
  configurationError: string,
  message: string,
  companyId = '',
  infoMessage = '',
  email = '',
) {
  let rememberedCompany = '';
  let rememberedEmail = '';
  try {
    rememberedCompany = window.localStorage.getItem('cenit-last-company') ?? '';
    rememberedEmail = window.localStorage.getItem('cenit-last-email') ?? '';
  } catch {
    // Sin almacenamiento disponible.
  }
  const companyValue = companyId || rememberedCompany;
  const emailValue = email || rememberedEmail;
  return `
    <main class="auth-page">
      <section class="auth-card">
        <a class="brand auth-brand" href="#/home"><span class="brand-mark">C</span><span>Cenit</span></a>
        <p class="eyebrow">MESA DE AYUDA</p>
        <h1>Bienvenido</h1>
        <p class="muted">Ingresa para consultar y gestionar tus solicitudes.</p>
        ${configurationError ? `<div class="notice error">${escapeHtml(configurationError)}</div>` : ''}
        ${infoMessage ? `<div class="notice">${escapeHtml(infoMessage)}</div>` : ''}
        ${message ? `<div class="notice error" role="alert">${escapeHtml(message)}</div>` : ''}
        <form id="login-form" class="form-stack">
          <label>ID de empresa<input name="companyId" inputmode="numeric" pattern="([0-9]{4}|[0-9]{10})" maxlength="10" autocomplete="off" value="${escapeHtml(companyValue)}" required></label>
          <label>Correo electrónico<input name="email" type="email" autocomplete="username" required maxlength="254" value="${escapeHtml(emailValue)}"></label>
          <label>Contraseña
            <span class="password-field">
              <input name="password" type="password" autocomplete="current-password" required>
              <button class="text-button" type="button" data-action="toggle-password">Mostrar</button>
            </span>
          </label>
          <button class="button primary wide" type="submit" ${configurationError ? 'disabled' : ''}>Iniciar sesión</button>
        </form>
        <button class="text-button" type="button" data-action="forgot">Olvidé mi contraseña</button>
        <button class="button secondary wide" type="button" data-action="report-error">Reportar error</button>
        <a class="home-link" href="#/home">Volver a la página de inicio</a>
        <p class="footnote">El acceso es por invitación. Solicita una cuenta al administrador.</p>
      </section>
    </main>
    <dialog id="modal" class="modal"></dialog>
    <div id="toast" role="status" aria-live="polite"></div>`;
}

export function renderAdminEmailVerificationView(email: string) {
  return `
    <main class="auth-page">
      <section class="auth-card">
        <a class="brand auth-brand" href="#/home"><span class="brand-mark">C</span><span>Cenit</span></a>
        <p class="eyebrow">SEGURIDAD DE LA CUENTA</p>
        <h1>Verifica tu correo</h1>
        <p class="muted">Verifica tu correo para proteger la recuperación de la cuenta y configurar el segundo factor.</p>
        <p class="notice">Enviaremos el enlace a <strong>${escapeHtml(email)}</strong>.</p>
        <div class="form-stack">
          <button class="button primary wide" type="button" data-action="send-admin-verification">Enviar enlace de verificación</button>
          <button class="button secondary wide" type="button" data-action="check-admin-verification">Ya verifiqué mi correo</button>
          <button class="text-button" type="button" data-action="signout">Cerrar sesión</button>
        </div>
      </section>
    </main>
    <dialog id="modal" class="modal"></dialog>
    <div id="toast" role="status" aria-live="polite"></div>`;
}

export function renderAdminMfaEnrollmentView(
  email: string,
  qrCodeDataUrl = '',
  secretKey = '',
) {
  const enrollmentStarted = Boolean(qrCodeDataUrl && secretKey);
  return `
    <main class="auth-page">
      <section class="auth-card">
        <a class="brand auth-brand" href="#/home"><span class="brand-mark">C</span><span>Cenit</span></a>
        <p class="eyebrow">SEGURIDAD DE ADMINISTRADOR</p>
        <h1>Configura tu segundo factor</h1>
        <p class="muted">Usa una aplicación autenticadora compatible con TOTP. Este requisito aplica a administradores.</p>
        <p class="notice">Cuenta: <strong>${escapeHtml(email)}</strong></p>
        ${enrollmentStarted ? `
          <p>Escanea el QR con tu aplicación. Si no puedes escanearlo, ingresa esta clave manualmente:</p>
          <img class="mfa-qr" src="${escapeHtml(qrCodeDataUrl)}" alt="Código QR para configurar MFA">
          <p class="mfa-secret"><strong>Clave manual</strong><br><code>${escapeHtml(secretKey)}</code></p>
          <form id="admin-mfa-enroll-form" class="form-stack">
            <label>Código de 6 dígitos<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
            <button class="button primary wide" type="submit">Verificar y activar MFA</button>
          </form>
        ` : `
          <p>Antes de mostrar el código, confirma tu identidad con tu contraseña actual. La clave se almacena cifrada y solo se mostrará una vez.</p>
          <form id="admin-mfa-start-form" class="form-stack">
            <label>Contraseña actual<input name="password" type="password" autocomplete="current-password" required></label>
            <button class="button primary wide" type="submit">Continuar con la configuración</button>
          </form>
        `}
        <button class="text-button" type="button" data-action="signout">Cerrar sesión</button>
      </section>
    </main>
    <dialog id="modal" class="modal"></dialog>
    <div id="toast" role="status" aria-live="polite"></div>`;
}

export function renderMfaChallengeView(email: string, companyId: string, message = '') {
  return `
    <main class="auth-page">
      <section class="auth-card">
        <a class="brand auth-brand" href="#/home"><span class="brand-mark">C</span><span>Cenit</span></a>
        <p class="eyebrow">VERIFICACIÓN ADICIONAL</p>
        <h1>Confirma tu identidad</h1>
        <p class="muted">Ingresa el código actual de tu aplicación autenticadora para continuar.</p>
        ${message ? `<div class="notice error" role="alert">${escapeHtml(message)}</div>` : ''}
        <p class="notice">${escapeHtml(email)} · Empresa ${escapeHtml(companyId)}</p>
        <form id="mfa-challenge-form" class="form-stack">
          <label>Código de autenticación<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus></label>
          <button class="button primary wide" type="submit">Verificar e ingresar</button>
        </form>
        <button class="text-button" type="button" data-action="cancel-mfa">Volver al inicio de sesión</button>
      </section>
    </main>
    <dialog id="modal" class="modal"></dialog>
    <div id="toast" role="status" aria-live="polite"></div>`;
}
