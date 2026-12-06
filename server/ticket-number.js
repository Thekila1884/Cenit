export function ticketDisplayNumber(ticket, ticketId) {
  if (typeof ticket.companyCode === 'string'
    && /^[A-Z0-9]{1,6}$/.test(ticket.companyCode)
    && typeof ticket.ticketNumber === 'number'
    && Number.isSafeInteger(ticket.ticketNumber)
    && ticket.ticketNumber > 0) {
    return `${ticket.companyCode}-${String(ticket.ticketNumber).padStart(6, '0')}`;
  }
  return `TK-${ticketId.slice(0, 6).toUpperCase()}`;
}
