export const MAX_ERROR_REPORT_ATTACHMENTS = 5;
export const MAX_ERROR_REPORT_ATTACHMENT_SIZE = 20 * 1024 * 1024;
export const ERROR_REPORT_ATTACHMENT_CONTENT_TYPES = new Set([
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

export function isSafeErrorReportSegment(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function errorReportAttachmentAccess(role, isReporter) {
  if (role === 'admin') return 'admin';
  return isReporter ? 'reporter' : null;
}

export function errorReportAttachmentPath(companyId, reportId, uid, fileId) {
  return `error-report-attachments/${companyId}/${reportId}/${uid}/${fileId}`;
}

export function isValidErrorReportAttachment(attachment, companyId, reportId) {
  return typeof attachment === 'object'
    && attachment !== null
    && !Array.isArray(attachment)
    && typeof attachment.path === 'string'
    && attachment.path.startsWith(`error-report-attachments/${companyId}/${reportId}/`)
    && /^error-report-attachments\/[A-Za-z0-9_-]{4,10}\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}$/.test(attachment.path)
    && typeof attachment.name === 'string'
    && attachment.name.length > 0
    && attachment.name.length <= 255
    && ERROR_REPORT_ATTACHMENT_CONTENT_TYPES.has(attachment.contentType)
    && Number.isInteger(attachment.size)
    && attachment.size > 0
    && attachment.size <= MAX_ERROR_REPORT_ATTACHMENT_SIZE;
}
