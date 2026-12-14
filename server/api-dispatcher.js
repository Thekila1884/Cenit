import adminMfa from './routes/admin-mfa.js';
import contactSales from './routes/contact-sales.js';
import contractEmail from './routes/contract-email.js';
import deleteUser from './routes/delete-user.js';
import errorReportAttachments from './routes/error-report-attachments.js';
import inventoryAttachments from './routes/inventory-attachments.js';
import inviteUser from './routes/invite-user.js';
import paymentIntake from './routes/payment-intake.js';
import platformCompanies from './routes/platform-companies.js';
import platformErrorReports from './routes/platform-error-reports.js';
import reactivateUser from './routes/reactivate-user.js';
import sendErrorReport from './routes/send-error-report.js';
import sendPlatformNotification from './routes/send-platform-notification.js';
import syncUserProfile from './routes/sync-user-profile.js';
import ticketAttachments from './routes/ticket-attachments.js';
import updateUserDepartment from './routes/update-user-department.js';
import usersHistory from './routes/users-history.js';

const routeHandlers = new Map([
  ['admin-mfa', adminMfa],
  ['contact-sales', contactSales],
  ['contract-email', contractEmail],
  ['delete-user', deleteUser],
  ['error-report-attachments', errorReportAttachments],
  ['inventory-attachments', inventoryAttachments],
  ['invite-user', inviteUser],
  ['payment-intake', paymentIntake],
  ['platform-companies', platformCompanies],
  ['platform-error-reports', platformErrorReports],
  ['reactivate-user', reactivateUser],
  ['send-error-report', sendErrorReport],
  ['send-platform-notification', sendPlatformNotification],
  ['sync-user-profile', syncUserProfile],
  ['ticket-attachments', ticketAttachments],
  ['update-user-department', updateUserDepartment],
  ['users-history', usersHistory],
]);

export function getApiHandler(requestUrl) {
  if (typeof requestUrl !== 'string') return undefined;
  let url;
  try {
    url = new URL(requestUrl, 'http://localhost');
  } catch {
    return undefined;
  }
  const match = /^\/api\/([^/]+)\/?$/.exec(url.pathname);
  const directRoute = match?.[1] !== 'index' ? match?.[1] : undefined;
  const rewrittenRoutes = url.searchParams.getAll('route');
  const rewrittenRoute = rewrittenRoutes.length === 1 ? rewrittenRoutes[0] : undefined;
  const routeName = directRoute ?? rewrittenRoute;
  if (!routeName || routeName.includes('/')) return undefined;
  return routeHandlers.get(routeName);
}

export async function dispatchApiRequest(request, response) {
  const handler = getApiHandler(request.url);
  if (handler) return handler(request, response);
  response.setHeader('Cache-Control', 'no-store');
  return response.status(404).json({ error: 'Ruta de API no encontrada.' });
}
