import type { InventoryAttachment } from '../types';

export type InventoryAttachmentKind = 'reports' | 'history';

export const MAX_INVENTORY_ATTACHMENTS = 5;
export const MAX_INVENTORY_ATTACHMENT_SIZE = 20 * 1024 * 1024;
const inventoryReportFileAccepts = [
  '.mp4', '.webm', '.mov',
  '.pdf', '.txt', '.csv', '.rtf',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.odt', '.ods', '.odp',
];
export const INVENTORY_HISTORY_REPORT_ACCEPT = inventoryReportFileAccepts.join(',');
export const INVENTORY_REPORT_ACCEPT = [
  '.jpg', '.jpeg', '.png', '.gif', '.webp',
  ...inventoryReportFileAccepts,
].join(',');
export const INVENTORY_HISTORY_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp';

const imageContentTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

const reportContentTypes: Record<string, string> = {
  ...imageContentTypes,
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

export function inventoryAttachmentContentType(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = reportContentTypes[extension];
  return contentType && (!file.type || file.type === contentType) ? contentType : null;
}

export function validateInventoryAttachments(
  files: File[],
  kind: InventoryAttachmentKind,
  existingCount = 0,
): string | null {
  if (existingCount + files.length > MAX_INVENTORY_ATTACHMENTS) {
    return `Puedes guardar hasta ${MAX_INVENTORY_ATTACHMENTS} ${kind === 'history' ? 'archivos adjuntos por entrada' : 'reportes por equipo'}.`;
  }
  for (const file of files) {
    if (!file.name || file.name.length > 255) {
      return 'El nombre de cada archivo debe tener entre 1 y 255 caracteres.';
    }
    if (file.size <= 0 || file.size > MAX_INVENTORY_ATTACHMENT_SIZE) {
      return `Cada archivo debe pesar como máximo 20 MB: ${file.name}`;
    }
    if (!inventoryAttachmentContentType(file)) {
      return kind === 'history'
        ? `El tipo de archivo no está permitido en la bitácora: ${file.name}`
        : `El tipo de reporte no está permitido: ${file.name}`;
    }
  }
  return null;
}

export function inventoryAttachmentPath(
  companyId: string,
  assetId: string,
  kind: InventoryAttachmentKind,
  recordId: string,
  uid: string,
  fileId: string,
) {
  return `inventory-attachments/${companyId}/${assetId}/${kind}/${recordId}/${uid}/${fileId}`;
}

export function isInventoryAttachment(value: unknown): value is InventoryAttachment {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const attachment = value as Record<string, unknown>;
  return typeof attachment.path === 'string'
    && typeof attachment.name === 'string'
    && typeof attachment.contentType === 'string'
    && typeof attachment.size === 'number';
}
