/**
 * Shared builders for clean, plain-text Ask Employee / Ask Admin
 * WhatsApp and Email messages, including a direct RI-Desk ticket link.
 */

/**
 * Normalizes a ticket identifier without a leading hash for URL params.
 */
function normalizeTicketIdForUrl(ticket) {
  const raw = ticket?.id ?? ticket?.ticketNumber ?? '';
  return String(raw).trim().replace(/^#/, '');
}

/**
 * Returns the default RI-Desk URL to open the Manage Tickets screen
 * (and focus the specific ticket when an ID is available).
 */
export function getDefaultDeskLink(ticket) {
  const configuredOrigin = String(import.meta?.env?.VITE_APP_URL || '').trim();
  const runtimeOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const baseOrigin = (configuredOrigin || runtimeOrigin).replace(/\/+$/, '');
  if (!baseOrigin) return '';

  const ticketId = normalizeTicketIdForUrl(ticket);
  if (!ticketId) return `${baseOrigin}/tickets`;
  return `${baseOrigin}/tickets?ticket=${encodeURIComponent(ticketId)}`;
}

/**
 * Formats slug/lowercase ticket metadata into clean display text while preserving
 * existing custom mixed-case or uppercase names (e.g. "API").
 */
function formatDisplayValue(value = '', fallback = '—') {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (/[A-Z]/.test(raw)) return raw;
  return raw
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function normalizeAssigneeId(value) {
  if (value === null || value === undefined || value === 0) return '';
  const str = String(value).trim();
  if (!str || str === '0' || str.toLowerCase() === 'unassigned') return '';
  return str;
}

/**
 * Resolves whether a ticket is already assigned and matches the assigned
 * employee record by ID or name from the loaded employees list.
 */
export function resolveAssignedTicketEmployee(ticket, employees = []) {
  if (!ticket) {
    return {
      isAssigned: false,
      assignedId: '',
      assignedName: '',
      employee: null,
    };
  }

  const assignedId =
    normalizeAssigneeId(ticket.assignedToId) ||
    normalizeAssigneeId(ticket.assignedEmployeeId);
  const rawName = String(ticket.assignedTo || '').trim();
  const assignedName =
    rawName && rawName.toLowerCase() !== 'unassigned' ? rawName : '';

  const isAssigned = Boolean(assignedId || assignedName);
  if (!isAssigned) {
    return {
      isAssigned: false,
      assignedId: '',
      assignedName: '',
      employee: null,
    };
  }

  const list = Array.isArray(employees) ? employees : [];
  const employee =
    list.find(
      (emp) =>
        (assignedId && String(emp?.id ?? '').trim() === assignedId) ||
        (assignedName &&
          String(emp?.name || '').trim().toLowerCase() ===
            assignedName.toLowerCase())
    ) || null;

  return {
    isAssigned: true,
    assignedId,
    assignedName: employee?.name || assignedName,
    employee,
  };
}

/**
 * Resolves message instruction/query and transfer Work Left notes after trimming,
 * omitting Work Left when it duplicates the instruction/query text.
 */
export function resolveMessageAndWorkLeft(messageText, transferNotes) {
  const trimmedMessage = String(messageText ?? '').trim();
  const trimmedWorkLeft = String(transferNotes ?? '').trim();

  return {
    trimmedMessage,
    trimmedWorkLeft,
    showMessage: Boolean(trimmedMessage),
    showWorkLeft: Boolean(trimmedWorkLeft) && trimmedWorkLeft !== trimmedMessage,
  };
}

function formatDetailLine(label, value, boldLabels = false) {
  return boldLabels ? `• *${label}:* ${value}` : `• ${label}: ${value}`;
}

function formatSectionHeading(heading, boldLabels = false) {
  return boldLabels ? `*${heading}*` : heading;
}

/**
 * Builds common detail lines shared by Email and WhatsApp ticket templates.
 */
function buildTicketAndClientLines({
  ticket,
  workLeft = '',
  clientName,
  clientMobile,
  clientEmail,
  deskLink,
  boldLabels = false,
}) {
  const cleanClientName = String(clientName || '').trim() || 'Client';
  const cleanClientMobile = String(clientMobile || '').trim();
  const cleanClientEmail = String(clientEmail || '').trim();
  const cleanDescription = String(ticket?.description || '').trim() || '—';
  const cleanAssignedTo = String(ticket?.assignedTo || '').trim() || 'Unassigned';

  const lines = [
    formatSectionHeading('Ticket Details', boldLabels),
    formatDetailLine('Ticket ID', `#${ticket.id}`, boldLabels),
    formatDetailLine('Category', formatDisplayValue(ticket?.category, 'Recharge'), boldLabels),
    formatDetailLine('Priority', formatDisplayValue(ticket?.priority, 'Medium'), boldLabels),
    formatDetailLine('Status', formatDisplayValue(ticket?.status, 'Open'), boldLabels),
    formatDetailLine('Assigned To', cleanAssignedTo, boldLabels),
  ];

  if (workLeft) {
    lines.push(formatDetailLine('Work Left', workLeft, boldLabels));
  }

  lines.push(formatDetailLine('Description', cleanDescription, boldLabels));
  lines.push(``);
  lines.push(formatSectionHeading('Client Details', boldLabels));
  lines.push(formatDetailLine('Name', cleanClientName, boldLabels));

  if (cleanClientMobile) {
    lines.push(formatDetailLine('Mobile', cleanClientMobile, boldLabels));
  }
  if (cleanClientEmail) {
    lines.push(formatDetailLine('Email', cleanClientEmail, boldLabels));
  }

  const trimmedLink = String(deskLink || '').trim();
  if (trimmedLink) {
    lines.push(``);
    lines.push(formatSectionHeading('Open in RI-Desk:', boldLabels));
    lines.push(trimmedLink);
  }

  return lines;
}

/**
 * Assembles notification lines shared by Email and WhatsApp ticket templates.
 */
function buildNotificationMessage({
  headerLines,
  footerLines,
  messageHeading,
  messageText,
  ticket,
  clientName,
  clientMobile,
  clientEmail,
  deskLink,
  boldLabels = false,
}) {
  const { trimmedMessage, trimmedWorkLeft, showMessage, showWorkLeft } =
    resolveMessageAndWorkLeft(messageText, ticket?.transferNotes);

  const lines = [
    ...headerLines,
    ``,
    ...(showMessage
      ? [formatSectionHeading(`${messageHeading}:`, boldLabels), trimmedMessage, ``]
      : []),
    ...buildTicketAndClientLines({
      ticket,
      workLeft: showWorkLeft ? trimmedWorkLeft : '',
      clientName,
      clientMobile,
      clientEmail,
      deskLink,
      boldLabels,
    }),
    ``,
    ...footerLines,
  ];

  return lines.join('\n');
}

/**
 * Builds a clean, scannable WhatsApp message for Ask Employee and Ask Admin dialogs.
 */
export function buildAskWhatsAppMessage({
  recipientName,
  senderLabel,
  messageHeading,
  messageText,
  ticket,
  clientName,
  clientMobile,
  clientEmail,
  deskLink,
}) {
  return buildNotificationMessage({
    headerLines: [
      `*RI-Desk Support — Ticket #${ticket.id}*`,
      `To: ${recipientName}`,
    ],
    footerLines: [`_Sent by ${senderLabel} via RI-Desk_`],
    messageHeading,
    messageText,
    ticket,
    clientName,
    clientMobile,
    clientEmail,
    deskLink,
    boldLabels: true,
  });
}

/**
 * Builds a clean, scannable plain-text Email body for Ask Employee and Ask Admin dialogs.
 */
export function buildAskEmailBody({
  recipientName,
  messageHeading,
  messageText,
  senderName,
  signatureLine,
  ticket,
  clientName,
  clientMobile,
  clientEmail,
  deskLink,
}) {
  return buildNotificationMessage({
    headerLines: [`Hello ${recipientName},`],
    footerLines: [`Best regards,`, senderName, signatureLine],
    messageHeading,
    messageText,
    ticket,
    clientName,
    clientMobile,
    clientEmail,
    deskLink,
    boldLabels: false,
  });
}

/**
 * Resolves the logged-in user's display name from props or stored JWT payload.
 */
export function resolveCurrentUserName(currentUser, token, fallback = 'User') {
  if (currentUser?.name) return currentUser.name;
  try {
    if (token) {
      const payload = token.split('.')[1];
      if (payload) {
        const decoded = JSON.parse(
          atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
        );
        if (decoded?.name) return decoded.name;
      }
    }
  } catch {
    // Ignore malformed token payload
  }
  return fallback;
}
