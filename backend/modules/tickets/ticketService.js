import { getAllTickets, addTicket, findTicketById, updateTicket } from '../../utils/ticketStore.js';
import { syncClientsWithTickets } from '../../utils/clientStore.js';
import { getStatusesByEntity, getEntityStatusLabel } from '../../utils/statusStore.js';
import {
  issueTrackingToken,
  validateTrackingToken,
  getCommentsByTicketId,
  addTicketComment,
} from '../../utils/ticketTrackingStore.js';
import { addNotification } from '../../utils/notificationStore.js';
import { dispatchEventNotification } from '../../utils/eventNotificationService.js';

/**
 * Creates and saves a new public ticket using existing ticket storage,
 * and issues a unique 48-character secret code + tracking URL (hashed at rest).
 *
 * @param {object} ticketData - Sanitized data from validateRaiseTicket
 * @param {object} [options]
 * @param {string} [options.publicAppUrl] - Base frontend origin for building trackingUrl
 * @returns {Promise<{ ticket: object, secretCode: string, trackingPath: string, trackingUrl: string, trackingExpiresAt: string }>}
 */
export async function raiseNewTicket(ticketData, { publicAppUrl = '' } = {}) {
  const tickets = await getAllTickets();

  // Generate next sequential ticket ID matching #TKT-xxxx format
  const nextNumber =
    tickets.reduce((max, ticket) => {
      const match = String(ticket.id).match(/^TKT-(\d+)$/i);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 1000) + 1;

  const ticketId = `TKT-${nextNumber}`;
  const now = new Date().toISOString();
  const priority = 'low';
  const activeTicketStatuses = await getStatusesByEntity('ticket', { includeInactive: false });
  const openStatus = activeTicketStatuses.find(
    (s) => String(s?.value || '').trim().toLowerCase() === 'open'
  );
  const status = openStatus?.value || 'open';

  // Capitalize category cleanly (e.g. recharge -> Recharge)
  const rawCat = ticketData.category.trim();
  const formattedCategory = rawCat.charAt(0).toUpperCase() + rawCat.slice(1);

  // Generate initial creation audit log (exclusively for clients)
  const initialLog = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    performedBy: ticketData.name || 'Client',
    performedByRole: 'client',
    action: 'Ticket Raised',
    message: `Ticket raised by Client "${ticketData.name}" via Support Portal with Priority: "Low", Status: "Open", Category: "${formattedCategory}"`,
    priority: {
      old: null,
      new: priority,
    },
    status: {
      old: null,
      new: status,
    },
    assignment: {
      old: null,
      new: null,
      oldAssigned: false,
      newAssigned: false,
    },
    changes: [
      {
        field: 'Priority',
        oldValue: 'None',
        newValue: 'Low',
      },
      {
        field: 'Status',
        oldValue: 'None',
        newValue: 'Open',
      },
      {
        field: 'Assignment',
        oldValue: 'None',
        newValue: 'Not Assigned (Unassigned)',
        isAssigned: false,
      },
      {
        field: 'Description',
        oldValue: 'None',
        newValue: ticketData.description,
      },
    ],
  };

  if (ticketData.transactionId) {
    initialLog.changes.push({
      field: 'Transaction ID',
      oldValue: 'None',
      newValue: ticketData.transactionId,
    });
  }
  if (ticketData.amount) {
    initialLog.changes.push({
      field: 'Amount',
      oldValue: 'None',
      newValue: `₹${ticketData.amount}`,
    });
  }
  if (ticketData.providerName || ticketData.operator) {
    initialLog.changes.push({
      field: 'Provider / Operator',
      oldValue: 'None',
      newValue: ticketData.providerName || ticketData.operator,
    });
  }

  // Construct complete ticket matching existing database schema (strictly for clients)
  const newTicket = {
    id: ticketId,
    subject: ticketData.subject,
    userType: 'client',
    client: ticketData.name,
    customer: ticketData.name,
    clientMobile: ticketData.mobileNumber,
    customerMobile: ticketData.mobileNumber,
    clientEmail: ticketData.email || '',
    customerEmail: ticketData.email || '',
    email: ticketData.email || '',
    category: formattedCategory,
    description: ticketData.description,
    priority,
    status,
    createdBy: ticketData.name,
    createdById: null,
    source: 'self_service_portal',

    // Conditional transaction & provider fields (Req #7, #8, #10, #11)
    transactionId: ticketData.transactionId || null,
    amount: ticketData.amount || null,
    operator: ticketData.providerName || ticketData.operator || null,
    providerName: ticketData.providerName || ticketData.operator || null,
    screenshot: ticketData.screenshot || null,

    // Initial assignment status (Unassigned by default, will appear in admin/employee dashboard)
    assignedTo: null,
    assignedToId: null,

    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    resolution: null,
    resolutionTime: null,
    resolvedBy: null,
    resolvedById: null,

    logs: [initialLog],
  };

  // Persist ticket to MySQL storage (with JSON fallback)
  const savedTicket = await addTicket(newTicket);

  // Sync with client list so customer profile is indexed if applicable
  try {
    syncClientsWithTickets();
  } catch (syncErr) {
    console.warn('Client sync warning during raise ticket:', syncErr.message);
  }

  // Issue unique 48-char secret code (only HMAC-SHA256 hash is stored in DB)
  const { secretCode, tokenRecord } = await issueTrackingToken(savedTicket.id || ticketId, {
    createdBy: ticketData.name || 'Client',
  });

  const cleanBase = String(publicAppUrl || '').trim().replace(/\/+$/, '');
  const trackingPath = `/track-ticket/${secretCode}`;
  const trackingUrl = cleanBase ? `${cleanBase}${trackingPath}` : trackingPath;

  const dispatchPromise = dispatchEventNotification({
    eventKey: 'ticket_raised',
    recipient: {
      name: ticketData.name || 'Client',
      email: ticketData.email || '',
      mobileNumber: ticketData.mobileNumber || '',
    },
    data: {
      name: ticketData.name || 'Client',
      email: ticketData.email || '',
      mobileNumber: ticketData.mobileNumber || '',
      ticketId: savedTicket.id || ticketId,
      subject: ticketData.subject || '',
      trackingUrl,
      secretCode,
    },
    triggeredBy: ticketData.name || 'Client',
  }).catch((err) => {
    console.warn('Ticket raised notification error:', err?.message || err);
    return { ok: false, results: {} };
  });

  // Wait briefly (up to 5s) so normal SMTP/WhatsApp sends finish before responding
  const deliveryOutcome = await Promise.race([
    dispatchPromise,
    new Promise((resolve) => setTimeout(() => resolve({ ok: true, pending: true, results: null }), 5000)),
  ]);

  return {
    ticket: savedTicket,
    secretCode,
    trackingPath,
    trackingUrl,
    trackingExpiresAt: tokenRecord.expiresAt,
    deliveryStatus: deliveryOutcome?.results || { pending: true },
  };
}

function sanitizeTicketForPublicTracking(ticket, statusLabel, comments, tokenRecord) {
  const publicComments = Array.isArray(comments)
    ? comments
        .filter((cmt) => cmt && !cmt.isInternal)
        .map((cmt) => ({
          id: cmt.id,
          ticketId: cmt.ticketId,
          authorName: cmt.authorName,
          authorRole: cmt.authorRole,
          body: cmt.body,
          createdAt: cmt.createdAt,
        }))
    : [];

  return {
    id: ticket.id,
    subject: ticket.subject || '',
    category: ticket.category || '',
    description: ticket.description || '',
    priority: ticket.priority || 'low',
    status: ticket.status || 'open',
    statusLabel: statusLabel || ticket.status || 'Open',
    client: ticket.client || ticket.customer || '',
    providerName: ticket.providerName || ticket.operator || null,
    operator: ticket.operator || ticket.providerName || null,
    transactionId: ticket.transactionId || null,
    amount: ticket.amount ?? null,
    screenshot: ticket.screenshot || null,
    assignedTo: ticket.assignedTo || null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    resolvedAt: ticket.resolvedAt || null,
    comments: publicComments,
    tracking: {
      expiresAt: tokenRecord.expiresAt,
      lastAccessedAt: tokenRecord.lastAccessedAt,
    },
  };
}

/**
 * Retrieves a sanitized complaint + comments using a 48-character tracking secret code.
 */
export async function getPublicTicketByTrackingToken(rawToken) {
  const validation = await validateTrackingToken(rawToken, { touchLastAccessed: true });
  if (!validation.valid) {
    return validation;
  }

  const ticket = await findTicketById(validation.tokenRecord.ticketId);
  if (!ticket) {
    return {
      valid: false,
      statusCode: 404,
      code: 'TICKET_NOT_FOUND',
      error: 'Associated ticket was not found.',
    };
  }

  const [comments, statusLabel] = await Promise.all([
    getCommentsByTicketId(ticket.id, { includeInternal: false }),
    getEntityStatusLabel('ticket', ticket.status || 'open'),
  ]);

  return {
    valid: true,
    statusCode: 200,
    ticket: sanitizeTicketForPublicTracking(ticket, statusLabel, comments, validation.tokenRecord),
  };
}

/**
 * Adds a client comment using a valid 48-character tracking secret code.
 */
export async function addPublicCommentByTrackingToken(rawToken, body = {}) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const rawComment =
    typeof safeBody.comment === 'string'
      ? safeBody.comment
      : typeof safeBody.message === 'string'
      ? safeBody.message
      : '';
  const cleanComment = rawComment.trim();

  if (!cleanComment) {
    return {
      valid: false,
      statusCode: 400,
      code: 'INVALID_COMMENT',
      error: 'Comment cannot be empty.',
    };
  }
  if (cleanComment.length > 1000) {
    return {
      valid: false,
      statusCode: 400,
      code: 'INVALID_COMMENT',
      error: 'Comment cannot exceed 1000 characters.',
    };
  }

  const validation = await validateTrackingToken(rawToken, { touchLastAccessed: true });
  if (!validation.valid) {
    return validation;
  }

  const ticket = await findTicketById(validation.tokenRecord.ticketId);
  if (!ticket) {
    return {
      valid: false,
      statusCode: 404,
      code: 'TICKET_NOT_FOUND',
      error: 'Associated ticket was not found.',
    };
  }

  const rawAuthor =
    typeof safeBody.authorName === 'string' && safeBody.authorName.trim()
      ? safeBody.authorName.trim()
      : ticket.client || ticket.customer || 'Client';

  const commentRecord = await addTicketComment({
    ticketId: ticket.id,
    authorName: rawAuthor,
    authorRole: 'client',
    authorId: null,
    body: cleanComment,
    source: 'tracking_portal',
  });

  const existingLogs = Array.isArray(ticket.logs) ? ticket.logs : [];
  const nextLogs = [
    ...existingLogs,
    {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: commentRecord.createdAt,
      performedBy: commentRecord.authorName,
      performedByRole: 'client',
      action: 'Client Comment',
      message: `${commentRecord.authorName} added a comment via tracking link: "${cleanComment}"`,
      changes: [
        {
          field: 'Comment',
          oldValue: 'None',
          newValue: cleanComment,
        },
      ],
    },
  ];

  await updateTicket(ticket.id, {
    logs: nextLogs,
    updatedAt: commentRecord.createdAt,
  });

  if (ticket.assignedToId) {
    try {
      await addNotification({
        recipientUserId: ticket.assignedToId,
        recipientRole: 'employee',
        recipientName: ticket.assignedTo || 'Employee',
        ticketId: ticket.id,
        ticketSubject: ticket.subject || '',
        title: `New client comment on #${ticket.id}`,
        message: `${commentRecord.authorName}: ${cleanComment.slice(0, 140)}`,
        type: 'ticket_comment',
        performedBy: commentRecord.authorName,
        performedByRole: 'client',
      });
    } catch {
      // Non-critical notification failure
    }
  }

  return {
    valid: true,
    statusCode: 201,
    comment: commentRecord,
  };
}
