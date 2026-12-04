import type { Ticket } from '../types';

export function companyTicketCode(companyName: string) {
  const words = companyName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-zA-Z0-9]+/g) ?? [];
  const code = words.map((word) => word[0]).join('').slice(0, 6).toUpperCase();
  if (!code) throw new Error('No se pudieron obtener siglas válidas para la empresa.');
  return code;
}

export function ticketDisplayNumber(ticket: Pick<Ticket, 'id' | 'companyCode' | 'ticketNumber'>) {
  if (ticket.companyCode && /^[A-Z0-9]{1,6}$/.test(ticket.companyCode)
    && typeof ticket.ticketNumber === 'number'
    && Number.isSafeInteger(ticket.ticketNumber)
    && ticket.ticketNumber > 0) {
    return `${ticket.companyCode}-${String(ticket.ticketNumber).padStart(6, '0')}`;
  }
  return `TK-${ticket.id.slice(0, 6).toUpperCase()}`;
}
