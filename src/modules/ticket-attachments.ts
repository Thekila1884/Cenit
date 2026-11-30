import type { TicketAttachment } from '../types';

export const MAX_TICKET_ATTACHMENTS = 5;
export const MAX_TICKET_ATTACHMENT_SIZE = 20 * 1024 * 1024;
export const TICKET_ATTACHMENT_ACCEPT = [
  '.jpg', '.jpeg', '.png', '.gif', '.webp',
  '.mp4', '.webm', '.mov',
  '.pdf', '.txt', '.csv', '.rtf',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.odt', '.ods', '.odp',
].join(',');

const contentTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

export function ticketAttachmentContentType(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = contentTypes[extension];
  return contentType && (!file.type || file.type === contentType) ? contentType : null;
}

export function validateTicketAttachments(files: File[]): string | null {
  if (files.length > MAX_TICKET_ATTACHMENTS) {
    return `Puedes adjuntar hasta ${MAX_TICKET_ATTACHMENTS} archivos por mensaje.`;
  }
  for (const file of files) {
    if (!file.name || file.name.length > 255) {
      return 'El nombre de cada archivo debe tener entre 1 y 255 caracteres.';
    }
    if (file.size <= 0 || file.size > MAX_TICKET_ATTACHMENT_SIZE) {
      return `Cada archivo debe pesar como máximo 20 MB: ${file.name}`;
    }
    if (!ticketAttachmentContentType(file)) {
      return `El tipo de archivo no está permitido: ${file.name}`;
    }
  }
  return null;
}

export function ticketAttachmentPath(companyId: string, ticketId: string, uid: string, fileId: string) {
  return `ticket-attachments/${companyId}/${ticketId}/${uid}/${fileId}`;
}

export function formatAttachmentSize(size: number) {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function isTicketAttachment(value: unknown): value is TicketAttachment {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const attachment = value as Record<string, unknown>;
  return typeof attachment.path === 'string'
    && typeof attachment.name === 'string'
    && typeof attachment.contentType === 'string'
    && typeof attachment.size === 'number';
}
