import type { TicketAttachment } from '../types';
import {
  MAX_TICKET_ATTACHMENT_SIZE,
  MAX_TICKET_ATTACHMENTS,
  TICKET_ATTACHMENT_ACCEPT,
  ticketAttachmentContentType,
} from './ticket-attachments';

export const MAX_ERROR_REPORT_ATTACHMENTS = MAX_TICKET_ATTACHMENTS;
export const MAX_ERROR_REPORT_ATTACHMENT_SIZE = MAX_TICKET_ATTACHMENT_SIZE;
export const ERROR_REPORT_ATTACHMENT_ACCEPT = TICKET_ATTACHMENT_ACCEPT;
export const ERROR_REPORT_IMAGE_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp';
const ERROR_REPORT_IMAGE_CONTENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

export function validateErrorReportAttachments(files: File[], existingCount = 0): string | null {
  if (existingCount + files.length > MAX_ERROR_REPORT_ATTACHMENTS) {
    return `Puedes adjuntar hasta ${MAX_ERROR_REPORT_ATTACHMENTS} archivos por reporte de error.`;
  }
  for (const file of files) {
    if (!file.name || file.name.length > 255) {
      return 'El nombre de cada archivo debe tener entre 1 y 255 caracteres.';
    }
    if (file.size <= 0 || file.size > MAX_ERROR_REPORT_ATTACHMENT_SIZE) {
      return `Cada archivo debe pesar como máximo 20 MB: ${file.name}`;
    }
    if (!ticketAttachmentContentType(file)) {
      return `El tipo de archivo no está permitido: ${file.name}`;
    }
  }
  return null;
}

export function validateErrorReportImages(files: File[]): string | null {
  const attachmentError = validateErrorReportAttachments(files);
  if (attachmentError) return attachmentError;
  return files.some((file) => !ERROR_REPORT_IMAGE_CONTENT_TYPES.has(ticketAttachmentContentType(file) ?? ''))
    ? 'Adjunta solo imágenes JPG, PNG, GIF o WEBP.'
    : null;
}

export function errorReportAttachmentPath(
  companyId: string,
  reportId: string,
  uid: string,
  fileId: string,
) {
  return `error-report-attachments/${companyId}/${reportId}/${uid}/${fileId}`;
}

export function isErrorReportAttachment(value: unknown): value is TicketAttachment {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const attachment = value as Record<string, unknown>;
  return typeof attachment.path === 'string'
    && typeof attachment.name === 'string'
    && typeof attachment.contentType === 'string'
    && typeof attachment.size === 'number';
}
