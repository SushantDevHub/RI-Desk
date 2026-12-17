import { filterInternalNoteLogs, isTicketUnassigned } from './ticketAccess.js';

function normalizeDigits(val = '') {
  return String(val || '').replace(/\D/g, '');
}

export function normalizePhone10(val = '') {
  const digits = normalizeDigits(val);
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length > 10 && digits.startsWith('0')) {
    const trimmed = digits.replace(/^0+/, '');
    if (trimmed.length === 10) return trimmed;
  }
  return digits.length === 10 ? digits : '';
}

export function extractClientMobileCandidates(client = {}) {
  const out = new Set();
  for (const field of [client?.mobileNumber, client?.whatsappNumber]) {
    const parts = String(field || '')
      .split(/[\s,;/|]+/)
      .map((p) => normalizePhone10(p))
      .filter(Boolean);
    for (const p of parts) out.add(p);
  }
  return out;
}

export function doesTicketBelongToClient(ticket, client) {
  if (!ticket || !client) return false;

  const clientCode = String(client.clientCode || '').trim().toLowerCase();
  const ticketCode = String(ticket.clientCode || '').trim().toLowerCase();
  if (clientCode && ticketCode && clientCode === ticketCode) {
    return true;
  }

  const clientMobiles = extractClientMobileCandidates(client);
  const ticketMobiles = [ticket.clientMobile, ticket.customerMobile]
    .map((m) => normalizePhone10(m))
    .filter(Boolean);
  if (ticketMobiles.some((m) => clientMobiles.has(m))) {
    return true;
  }

  const clientEmail = String(client.email || '').trim().toLowerCase();
  const ticketEmails = [ticket.clientEmail, ticket.customerEmail, ticket.email]
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean);
  if (clientEmail && ticketEmails.includes(clientEmail)) {
    return true;
  }

  if (ticketMobiles.length === 0 && ticketEmails.length === 0) {
    const clientNames = [client.name, client.companyName]
      .map((n) => String(n || '').trim().toLowerCase())
      .filter(Boolean);
    const ticketNames = [ticket.client, ticket.customer, ticket.companyName]
      .map((n) => String(n || '').trim().toLowerCase())
      .filter(Boolean);
    if (clientNames.length > 0 && ticketNames.some((n) => clientNames.includes(n))) {
      return true;
    }
  }

  return false;
}

export function findMatchingClientsForTicket(ticket, clients = []) {
  if (!ticket || !Array.isArray(clients)) return [];
  return clients.filter((c) => c && c.clientCode && doesTicketBelongToClient(ticket, c));
}

export function buildFiveStageTimeline(ticket = {}, { comments = [] } = {}) {
  const normStatus = String(ticket?.status || 'open').trim().toLowerCase();
  const isClosed = normStatus === 'closed';
  const isResolved = normStatus === 'resolved' || isClosed || Boolean(ticket?.resolvedAt);
  const assignedFlag = !isTicketUnassigned(ticket);

  const publicLogs = filterInternalNoteLogs(ticket?.logs || []);
  const assignLog = publicLogs.find(
    (l) => l?.assignment?.newAssigned || /assignment|transfer/i.test(String(l?.action || ''))
  );
  const investigationLog = publicLogs.find(
    (l) =>
      String(l?.status?.new || '').toLowerCase() === 'in-progress' ||
      (Array.isArray(l?.changes) &&
        l.changes.some(
          (c) =>
            String(c?.field || '').toLowerCase() === 'status' &&
            /progress|investigat/i.test(String(c?.newValue || ''))
        ))
  );
  const resolvedLog = publicLogs.find(
    (l) => String(l?.status?.new || '').toLowerCase() === 'resolved'
  );
  const closedLog = publicLogs.find(
    (l) => String(l?.status?.new || '').toLowerCase() === 'closed'
  );

  const hasStaffComment = (Array.isArray(comments) ? comments : []).some(
    (c) => c && !c.isInternal && (c.authorRole === 'admin' || c.authorRole === 'employee')
  );
  const hasActiveInvestigation =
    normStatus === 'in-progress' ||
    Boolean(ticket?.last_employee_action_at) ||
    Boolean(investigationLog) ||
    hasStaffComment;

  const assignedCompleted = assignedFlag || isResolved || hasActiveInvestigation || Boolean(assignLog);
  const assigneeName = String(ticket?.assignedTo || '').trim();

  return [
    {
      key: 'raised',
      step: 1,
      label: 'Ticket Raised',
      state: 'completed',
      timestamp: ticket?.createdAt || null,
      detail: ticket?.client
        ? `Submitted by ${ticket.client}`
        : 'Support ticket registered',
    },
    {
      key: 'assigned',
      step: 2,
      label: 'Assigned to Employee',
      state: assignedCompleted ? 'completed' : 'current',
      timestamp: ticket?.assignedAt || assignLog?.timestamp || null,
      detail: assigneeName
        ? `Assigned to ${assigneeName}`
        : assignedCompleted
        ? 'Assigned to support specialist'
        : 'Waiting for support specialist assignment',
    },
    {
      key: 'investigation',
      step: 3,
      label: 'Under Investigation',
      state: isResolved ? 'completed' : assignedCompleted ? 'current' : 'pending',
      timestamp:
        investigationLog?.timestamp ||
        ticket?.last_employee_action_at ||
        (assignedCompleted ? ticket?.assignedAt || assignLog?.timestamp || null : null),
      detail: isResolved
        ? 'Investigation completed'
        : hasActiveInvestigation
        ? ticket?.last_employee_action_type || 'Team is actively investigating your issue'
        : assignedCompleted
        ? 'Queued with assigned specialist for investigation'
        : 'Begins once assigned to an employee',
    },
    {
      key: 'resolution',
      step: 4,
      label: 'Resolution',
      state: isResolved ? 'completed' : 'pending',
      timestamp: ticket?.resolvedAt || resolvedLog?.timestamp || null,
      detail: isResolved
        ? ticket?.resolutionTime
          ? `Resolved (${ticket.resolutionTime})`
          : 'Issue resolved by support team'
        : 'Awaiting resolution from support team',
    },
    {
      key: 'closed',
      step: 5,
      label: 'Ticket Closed',
      state: isClosed ? 'completed' : isResolved ? 'current' : 'pending',
      timestamp: isClosed ? closedLog?.timestamp || ticket?.updatedAt || ticket?.resolvedAt || null : null,
      detail: isClosed
        ? 'Ticket completed and closed'
        : isResolved
        ? 'Resolution provided — ready for final closure'
        : 'Pending final closure',
    },
  ];
}

export function sanitizeTicketForClient(
  ticket,
  { statusLabel = '', comments = [] } = {}
) {
  if (!ticket) return null;
  const publicComments = (Array.isArray(comments) ? comments : [])
    .filter((c) => c && !c.isInternal)
    .map((c) => ({
      id: c.id,
      ticketId: c.ticketId,
      authorName: c.authorName,
      authorRole: c.authorRole,
      body: c.body,
      source: c.source,
      createdAt: c.createdAt,
    }));

  const publicLogs = filterInternalNoteLogs(ticket.logs || []).map((log) => ({
    id: log.id,
    timestamp: log.timestamp,
    performedBy: log.performedBy,
    performedByRole: log.performedByRole,
    action: log.action,
    message: log.message,
  }));

  const timeline = buildFiveStageTimeline(ticket, { comments: publicComments });
  const resolvedStatusLabel =
    statusLabel ||
    (String(ticket.status || '').toLowerCase() === 'in-progress'
      ? 'In Progress'
      : String(ticket.status || 'open').replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()));

  return {
    id: ticket.id,
    subject: ticket.subject || '',
    category: ticket.category || '',
    description: ticket.description || '',
    priority: ticket.priority || 'low',
    status: ticket.status || 'open',
    statusLabel: resolvedStatusLabel,
    companyName: ticket.companyName || '',
    client: ticket.client || ticket.customer || '',
    clientCode: ticket.clientCode || '',
    providerName: ticket.providerName || ticket.operator || null,
    operator: ticket.operator || ticket.providerName || null,
    transactionId: ticket.transactionId || null,
    amount: ticket.amount ?? null,
    assignedTo: ticket.assignedTo || null,
    assignedAt: ticket.assignedAt || null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    resolvedAt: ticket.resolvedAt || null,
    resolutionTime: ticket.resolutionTime || null,
    commentsCount: publicComments.length,
    comments: publicComments,
    logs: publicLogs,
    timeline,
  };
}
