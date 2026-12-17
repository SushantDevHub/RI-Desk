import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { findClientByCode, findClientById } from '../../utils/clientStore.js';
import { normalizeClientCode } from '../clients/clientService.js';
import { getAllTickets, findTicketById, updateTicket } from '../../utils/ticketStore.js';
import { getCommentsByTicketId, addTicketComment } from '../../utils/ticketCommentsStore.js';
import { getEntityStatusLabel, getStatusesByEntity } from '../../utils/statusStore.js';
import { addNotification } from '../../utils/notificationStore.js';
import { dispatchEventNotification } from '../../utils/eventNotificationService.js';
import { COMPANY_NAME_DEFAULT } from '../../utils/notificationSettingsStore.js';
import { isSafeStringId } from '../../utils/inputValidation.js';
import { emitTicketCommentAdded } from '../../utils/socketServer.js';
import {
  doesTicketBelongToClient,
  extractClientMobileCandidates,
  normalizePhone10,
  sanitizeTicketForClient,
} from '../tickets/ticketTimeline.js';

const OTP_EXPIRY_MS = 10 * 60 * 1000;
export const CLIENT_SUPPORT_SESSION_TTL_SECONDS = 60 * 60; // 1 hour
const MAX_OTP_ATTEMPTS = 5;
const MAX_OTP_STORE_ENTRIES = 10000;
const clientOtpStore = new Map();

function pruneExpiredClientOtps(now = Date.now()) {
  for (const [key, entry] of clientOtpStore.entries()) {
    if (!entry || entry.expiresAt <= now) {
      clientOtpStore.delete(key);
    }
  }
  while (clientOtpStore.size >= MAX_OTP_STORE_ENTRIES) {
    const oldestKey = clientOtpStore.keys().next().value;
    if (oldestKey === undefined) break;
    clientOtpStore.delete(oldestKey);
  }
}

function hashClientOtp(storeKey, otp) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    throw new Error('Server authentication configuration error.');
  }
  return crypto
    .createHmac('sha256', `client_support_otp:${secret}`)
    .update(`${storeKey}:${otp}`)
    .digest('hex');
}

export function buildClientOtpStoreKey(clientCode = '', mobileNumber = '') {
  return `${String(clientCode || '').trim().toLowerCase()}:${normalizePhone10(mobileNumber)}`;
}

export function parseClientLoginInput(body = {}) {
  const rawCode =
    typeof body.clientCode === 'string'
      ? body.clientCode
      : typeof body.code === 'string'
      ? body.code
      : '';
  const cleanCode = normalizeClientCode(rawCode);

  const rawMobile =
    typeof body.mobileNumber === 'string' || typeof body.mobileNumber === 'number'
      ? String(body.mobileNumber)
      : typeof body.mobile === 'string' || typeof body.mobile === 'number'
      ? String(body.mobile)
      : '';
  const cleanMobile = normalizePhone10(rawMobile);

  return {
    clientCode: cleanCode,
    mobileNumber: cleanMobile,
    isValidCode: Boolean(cleanCode && cleanCode.length <= 64),
    isValidMobile: /^\d{10}$/.test(cleanMobile),
  };
}

export async function requestClientSupportOtp(body = {}, { deps = {} } = {}) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    const err = new Error('Server authentication configuration error.');
    err.statusCode = 500;
    throw err;
  }

  const parsed = parseClientLoginInput(body);
  if (!parsed.isValidCode) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Please enter a valid Client Code.',
    };
  }
  if (!parsed.isValidMobile) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Please enter a valid 10-digit registered mobile number.',
    };
  }

  const lookupClient = deps.findClientByCode || findClientByCode;
  const notifier = deps.dispatchEventNotification || dispatchEventNotification;

  const client = await lookupClient(parsed.clientCode);
  const clientMobiles = client ? extractClientMobileCandidates(client) : new Set();

  if (client && clientMobiles.has(parsed.mobileNumber)) {
    pruneExpiredClientOtps();
    const storeKey = buildClientOtpStoreKey(client.clientCode, parsed.mobileNumber);
    const otp = String(
      deps.generateOtp ? deps.generateOtp() : crypto.randomInt(100000, 1000000)
    );
    clientOtpStore.set(storeKey, {
      otpHash: hashClientOtp(storeKey, otp),
      expiresAt: Date.now() + OTP_EXPIRY_MS,
      attempts: 0,
      clientId: client.id,
      clientCode: client.clientCode,
    });

    const dispatchPromise = Promise.resolve(
      notifier({
        eventKey: 'login_otp',
        recipient: {
          name: client.name || client.companyName || 'Client',
          email: client.email || '',
          mobileNumber: parsed.mobileNumber,
          companyName: client.companyName || COMPANY_NAME_DEFAULT,
        },
        data: {
          name: client.name || client.companyName || 'Client',
          email: client.email || '',
          mobileNumber: parsed.mobileNumber,
          companyName: client.companyName || COMPANY_NAME_DEFAULT,
          otp,
          expiresIn: '10 minutes',
        },
        triggeredBy: `Support Center (${client.clientCode})`,
      })
    ).catch((err) => {
      console.warn('Client support OTP notification failed:', err?.message || err);
    });

    await Promise.race([
      dispatchPromise,
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  }

  return {
    ok: true,
    statusCode: 200,
    message: 'If your Client Code and registered mobile match, a 6-digit OTP has been sent.',
  };
}

export async function verifyClientSupportOtp(body = {}, { deps = {} } = {}) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    return {
      ok: false,
      statusCode: 500,
      error: 'Server authentication configuration error.',
    };
  }

  const parsed = parseClientLoginInput(body);
  const cleanOtp = typeof body?.otp === 'string' || typeof body?.otp === 'number'
    ? String(body.otp).trim()
    : '';

  if (!parsed.isValidCode || !parsed.isValidMobile || !/^\d{6}$/.test(cleanOtp)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Valid Client Code, 10-digit mobile number, and 6-digit OTP are required.',
    };
  }

  const lookupClient = deps.findClientByCode || findClientByCode;
  const client = await lookupClient(parsed.clientCode);
  if (!client || !extractClientMobileCandidates(client).has(parsed.mobileNumber)) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Invalid or expired verification OTP.',
    };
  }

  const storeKey = buildClientOtpStoreKey(client.clientCode, parsed.mobileNumber);
  const challenge = clientOtpStore.get(storeKey);
  if (!challenge || challenge.expiresAt < Date.now()) {
    clientOtpStore.delete(storeKey);
    return {
      ok: false,
      statusCode: 401,
      error: 'OTP has expired or was not requested.',
    };
  }

  challenge.attempts += 1;
  if (challenge.attempts > MAX_OTP_ATTEMPTS) {
    clientOtpStore.delete(storeKey);
    return {
      ok: false,
      statusCode: 429,
      error: 'Too many invalid OTP attempts. Please request a new OTP.',
    };
  }

  const submittedHash = hashClientOtp(storeKey, cleanOtp);
  const isMatch = crypto.timingSafeEqual(
    Buffer.from(challenge.otpHash, 'utf8'),
    Buffer.from(submittedHash, 'utf8')
  );
  if (!isMatch) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Invalid OTP code.',
    };
  }

  clientOtpStore.delete(storeKey);

  const token = jwt.sign(
    {
      scope: 'client_support',
      clientId: client.id,
      clientCode: client.clientCode,
      name: client.name || client.companyName || 'Client',
      companyName: client.companyName || '',
      mobileNumber: parsed.mobileNumber,
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: CLIENT_SUPPORT_SESSION_TTL_SECONDS,
    }
  );

  const expiresAt = new Date(Date.now() + CLIENT_SUPPORT_SESSION_TTL_SECONDS * 1000).toISOString();

  return {
    ok: true,
    statusCode: 200,
    token,
    expiresInSeconds: CLIENT_SUPPORT_SESSION_TTL_SECONDS,
    expiresAt,
    client: sanitizeClientProfile(client, parsed.mobileNumber),
  };
}

export function sanitizeClientProfile(client, fallbackMobile = '') {
  if (!client) return null;
  return {
    id: client.id,
    clientCode: client.clientCode,
    name: client.name || client.companyName || 'Client',
    companyName: client.companyName || '',
    mobileNumber: normalizePhone10(client.mobileNumber) || fallbackMobile || '',
    email: client.email || '',
    status: client.status || 'active',
  };
}

export async function listClientSupportTickets(client, { deps = {} } = {}) {
  const loadTickets = deps.getAllTickets || getAllTickets;
  const loadStatuses = deps.getStatusesByEntity || getStatusesByEntity;
  const loadComments = deps.getCommentsByTicketId || getCommentsByTicketId;

  const [allTickets, allStatuses] = await Promise.all([
    loadTickets(),
    loadStatuses('ticket', { includeInactive: true }),
  ]);

  const labelBySlug = new Map(
    (Array.isArray(allStatuses) ? allStatuses : []).map((s) => [s.value, s.label])
  );

  const ownedTickets = (Array.isArray(allTickets) ? allTickets : [])
    .filter((t) => doesTicketBelongToClient(t, client))
    .sort((a, b) => {
      const ta = Date.parse(b?.createdAt || '') || 0;
      const tb = Date.parse(a?.createdAt || '') || 0;
      return ta - tb;
    });

  const enriched = await Promise.all(
    ownedTickets.map(async (ticket) => {
      const comments = await loadComments(ticket.id, { includeInternal: false });
      const statusSlug = String(ticket.status || 'open').trim().toLowerCase();
      const statusLabel = labelBySlug.get(statusSlug) || '';
      return sanitizeTicketForClient(ticket, { statusLabel, comments });
    })
  );

  const summary = {
    total: enriched.length,
    open: enriched.filter((t) => String(t.status).toLowerCase() === 'open').length,
    inProgress: enriched.filter((t) => String(t.status).toLowerCase() === 'in-progress').length,
    resolved: enriched.filter((t) => String(t.status).toLowerCase() === 'resolved').length,
    closed: enriched.filter((t) => String(t.status).toLowerCase() === 'closed').length,
  };

  return { tickets: enriched, summary };
}

export async function getClientSupportTicketDetail(client, ticketId, { deps = {} } = {}) {
  if (!isSafeStringId(ticketId)) {
    return { ok: false, statusCode: 400, error: 'Invalid ticket ID.' };
  }
  const loadTicket = deps.findTicketById || findTicketById;
  const loadComments = deps.getCommentsByTicketId || getCommentsByTicketId;
  const loadStatusLabel = deps.getEntityStatusLabel || getEntityStatusLabel;

  const ticket = await loadTicket(ticketId.trim());
  if (!ticket || !doesTicketBelongToClient(ticket, client)) {
    return { ok: false, statusCode: 404, error: 'Ticket not found.' };
  }

  const [comments, statusLabel] = await Promise.all([
    loadComments(ticket.id, { includeInternal: false }),
    loadStatusLabel('ticket', ticket.status || 'open'),
  ]);

  return {
    ok: true,
    statusCode: 200,
    ticket: sanitizeTicketForClient(ticket, { statusLabel, comments }),
  };
}

export async function addClientSupportTicketComment(
  client,
  ticketId,
  body = {},
  { deps = {} } = {}
) {
  if (!isSafeStringId(ticketId)) {
    return { ok: false, statusCode: 400, error: 'Invalid ticket ID.' };
  }

  const rawComment =
    typeof body?.comment === 'string'
      ? body.comment
      : typeof body?.message === 'string'
      ? body.message
      : '';
  const cleanComment = rawComment.trim();
  if (!cleanComment) {
    return { ok: false, statusCode: 400, error: 'Comment cannot be empty.' };
  }
  if (cleanComment.length > 1000) {
    return { ok: false, statusCode: 400, error: 'Comment cannot exceed 1000 characters.' };
  }

  const loadTicket = deps.findTicketById || findTicketById;
  const saveComment = deps.addTicketComment || addTicketComment;
  const saveTicket = deps.updateTicket || updateTicket;
  const notify = deps.addNotification || addNotification;
  const emitComment = deps.emitTicketCommentAdded || emitTicketCommentAdded;

  const ticket = await loadTicket(ticketId.trim());
  if (!ticket || !doesTicketBelongToClient(ticket, client)) {
    return { ok: false, statusCode: 404, error: 'Ticket not found.' };
  }

  const authorName = String(client?.name || client?.companyName || ticket.client || 'Client')
    .trim()
    .slice(0, 150);

  const commentRecord = await saveComment({
    ticketId: ticket.id,
    authorName,
    authorRole: 'client',
    authorId: null,
    body: cleanComment,
    isInternal: false,
    source: 'support_center',
  });

  const existingLogs = Array.isArray(ticket.logs) ? ticket.logs : [];
  const nextLogs = [
    ...existingLogs,
    {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: commentRecord.createdAt,
      performedBy: authorName,
      performedByRole: 'client',
      action: 'Client Comment',
      message: `${authorName} added a comment via Support Center: "${cleanComment}"`,
      changes: [
        {
          field: 'Comment',
          oldValue: 'None',
          newValue: cleanComment,
        },
      ],
    },
  ];

  const updatedTicket = await saveTicket(ticket.id, {
    logs: nextLogs,
    updatedAt: commentRecord.createdAt,
  });

  try {
    await notify({
      recipientId: ticket.assignedToId || 'admins',
      recipientName: ticket.assignedTo || 'Admin',
      senderId: null,
      senderName: authorName,
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber || ticket.id,
      ticketSubject: ticket.subject || ticket.category || 'Ticket',
      workLeft: cleanComment.slice(0, 140),
      type: 'ticket_comment',
    });
  } catch {
    // Non-critical notification
  }

  void emitComment(updatedTicket || { ...ticket, logs: nextLogs }, commentRecord);

  return {
    ok: true,
    statusCode: 201,
    comment: commentRecord,
  };
}

export async function resolveClientFromSupportJwt(token) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret || !token) return null;
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (decoded?.scope !== 'client_support') return null;
  const client = await findClientById(decoded.clientId || decoded.clientCode);
  if (!client) return null;
  return client;
}

export function resetClientSupportOtpStore() {
  clientOtpStore.clear();
}
