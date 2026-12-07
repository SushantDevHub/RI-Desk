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
 * Builds common plain-text detail lines shared by WhatsApp and Email messages.
 */
function buildTicketAndClientLines({
  ticket,
  clientName,
  clientMobile,
  clientEmail,
  deskLink,
}) {
  const lines = [
    `Ticket Details:`,
    `Ticket ID: #${ticket.id}`,
    `Category: ${ticket.category ? String(ticket.category).toUpperCase() : 'RECHARGE'}`,
    `Priority: ${ticket.priority ? String(ticket.priority).toUpperCase() : 'MEDIUM'}`,
    `Status: ${ticket.status ? String(ticket.status).toUpperCase() : 'OPEN'}`,
    `Assigned To: ${ticket.assignedTo || 'Unassigned'}`,
  ];

  if (ticket.transferNotes) {
    lines.push(`Work Left: ${ticket.transferNotes}`);
  }

  lines.push(`Description: ${ticket.description || '—'}`);
  lines.push(``);
  lines.push(`Client Details:`);
  lines.push(`Name: ${clientName}`);

  if (clientMobile) {
    lines.push(`Mobile: ${clientMobile}`);
  }
  if (clientEmail) {
    lines.push(`Email: ${clientEmail}`);
  }

  const trimmedLink = String(deskLink || '').trim();
  if (trimmedLink) {
    lines.push(``);
    lines.push(`Open Desk: ${trimmedLink}`);
  }

  return lines;
}

/**
 * Builds a clean, simple WhatsApp message without cluttered formatting characters.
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
  const lines = [
    `RI-Desk Support - Ticket #${ticket.id}`,
    `To: ${recipientName}`,
    ``,
    `${messageHeading}:`,
    messageText,
    ``,
    ...buildTicketAndClientLines({
      ticket,
      clientName,
      clientMobile,
      clientEmail,
      deskLink,
    }),
    ``,
    `Sent by ${senderLabel} via RI-Desk`,
  ];

  return lines.join('\n');
}

/**
 * Builds a clean, simple Email body matching the WhatsApp structure and desk link.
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
  const lines = [
    `Hi ${recipientName},`,
    ``,
    `${messageHeading}:`,
    messageText,
    ``,
    ...buildTicketAndClientLines({
      ticket,
      clientName,
      clientMobile,
      clientEmail,
      deskLink,
    }),
    ``,
    `Regards,`,
    senderName,
    signatureLine,
  ];

  return lines.join('\n');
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
