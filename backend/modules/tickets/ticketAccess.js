const EMPLOYEE_EDITABLE_TICKET_FIELDS = new Set(['category', 'priority', 'status']);

function matchesUserId(ticketId, userId) {
  return (
    ticketId !== null &&
    ticketId !== undefined &&
    String(ticketId).trim() === String(userId).trim()
  );
}

export function isTicketAssignedToUser(ticket, user) {
  if (!ticket || !user || user.role !== 'employee') return false;
  const userId = String(user.id ?? '').trim();
  if (!userId) return false;
  return (
    matchesUserId(ticket.assignedToId, userId) ||
    matchesUserId(ticket.assignedEmployeeId, userId)
  );
}

export function isTicketUnassigned(ticket) {
  if (!ticket) return true;
  const hasAssignedId = [ticket.assignedToId, ticket.assignedEmployeeId].some(
    (id) => {
      if (id === null || id === undefined) return false;
      const normalizedId = String(id).trim().toLowerCase();
      return normalizedId !== '' && normalizedId !== '0' && normalizedId !== 'unassigned';
    }
  );
  const assignedName = String(ticket.assignedTo || '').trim().toLowerCase();
  const hasAssignedName = Boolean(assignedName) && assignedName !== 'unassigned';
  return !hasAssignedId && !hasAssignedName;
}

export function canAccessTicket(ticket, user) {
  if (!ticket || !user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'employee') return false;
  const userId = String(user.id ?? '').trim();
  if (!userId) return false;
  return (
    isTicketAssignedToUser(ticket, user) ||
    matchesUserId(ticket.createdById, userId)
  );
}

export function canViewTicket(ticket, user) {
  if (!ticket || !user) return false;
  if (user.role === 'admin') return true;
  return user.role === 'employee' && (isTicketUnassigned(ticket) || canAccessTicket(ticket, user));
}

export function canEmployeeEditTicketFields(ticket, user, updates) {
  if (user?.role !== 'employee' || !canViewTicket(ticket, user)) return false;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return false;

  const fields = Object.keys(updates);
  return fields.length > 0 && fields.every((field) => EMPLOYEE_EDITABLE_TICKET_FIELDS.has(field));
}

export function canEmployeeDeleteTicket(ticket, user) {
  return user?.role === 'employee' && isTicketUnassigned(ticket) && canViewTicket(ticket, user);
}

export function canEmployeeChangeTicketStatus(ticket, user, nextStatus) {
  if (user?.role !== 'employee') return false;
  return (
    String(ticket?.status || '').trim().toLowerCase() !== 'resolved' ||
    String(nextStatus || '').trim().toLowerCase() === 'resolved'
  );
}

export function filterInternalNoteLogs(logs) {
  if (!Array.isArray(logs)) return [];
  return logs.filter((log) => {
    const action = String(log?.action || '').trim().toLowerCase();
    const isInternalAction = action === 'internal note' || action.startsWith('internal note ');
    const hasInternalChange = Array.isArray(log?.changes) &&
      log.changes.some((change) => String(change?.field || '').trim().toLowerCase() === 'internal note');
    return !isInternalAction && !hasInternalChange;
  });
}
