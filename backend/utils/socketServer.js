import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { findUserById } from './userStore.js';
import { findClientById, getAllClients } from './clientStore.js';
import { findTicketById } from './ticketStore.js';
import { getCommentsByTicketId } from './ticketCommentsStore.js';
import { getEntityStatusLabel } from './statusStore.js';
import {
  doesTicketBelongToClient,
  findMatchingClientsForTicket,
  sanitizeTicketForClient,
} from '../modules/tickets/ticketTimeline.js';
import { getAllowedOriginList, isOriginAllowed } from './publicAppUrl.js';

let ioInstance = null;

function clientRoom(clientCode = '') {
  return `client:${String(clientCode || '').trim().toLowerCase()}`;
}

function ticketClientRoom(ticketId = '') {
  return `ticket:client:${String(ticketId || '').trim()}`;
}

function ticketStaffRoom(ticketId = '') {
  return `ticket:staff:${String(ticketId || '').trim()}`;
}

export function getIO() {
  return ioInstance;
}

export function initSocketServer(httpServer, { allowedOrigins = getAllowedOriginList() } = {}) {
  if (!httpServer) return null;

  ioInstance = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (isOriginAllowed(origin, allowedOrigins)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance.use(async (socket, next) => {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return next(new Error('Server authentication configuration error.'));
      }

      const token =
        socket.handshake.auth?.token ||
        (typeof socket.handshake.headers?.authorization === 'string' &&
        socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : '');

      if (!token) {
        return next(new Error('Authentication required.'));
      }

      const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });

      if (decoded?.scope === 'client_support') {
        const client = await findClientById(decoded.clientId || decoded.clientCode);
        if (!client || !client.clientCode) {
          return next(new Error('Client account not found.'));
        }
        socket.data.actor = {
          kind: 'client',
          clientId: client.id,
          clientCode: client.clientCode,
          name: client.name || client.companyName || 'Client',
          expiresAt: decoded?.exp ? Number(decoded.exp) * 1000 : null,
        };
        return next();
      }

      const user = await findUserById(decoded?.id);
      if (!user || (user.role !== 'admin' && user.status === 'inactive')) {
        return next(new Error('Unauthorized or inactive user account.'));
      }
      socket.data.actor = {
        kind: 'staff',
        userId: user.id,
        role: user.role,
        name: user.name,
      };
      return next();
    } catch {
      return next(new Error('Invalid or expired socket token.'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const actor = socket.data.actor;
    if (!actor) {
      socket.disconnect(true);
      return;
    }

    if (actor.kind === 'client') {
      let expiryTimer = null;
      if (actor.expiresAt) {
        const remainingMs = actor.expiresAt - Date.now();
        if (remainingMs <= 0) {
          socket.disconnect(true);
          return;
        }
        expiryTimer = setTimeout(() => {
          socket.disconnect(true);
        }, Math.min(remainingMs, 2147483647));
        if (typeof expiryTimer.unref === 'function') {
          expiryTimer.unref();
        }
      }

      socket.join(clientRoom(actor.clientCode));
      socket.on('ticket:subscribe', async (ticketId) => {
        if (actor.expiresAt && Date.now() >= actor.expiresAt) {
          socket.disconnect(true);
          return;
        }
        try {
          const cleanId = typeof ticketId === 'string' ? ticketId.trim() : '';
          if (!cleanId) return;
          const [ticket, client] = await Promise.all([
            findTicketById(cleanId),
            findClientById(actor.clientId),
          ]);
          if (ticket && client && doesTicketBelongToClient(ticket, client)) {
            socket.join(ticketClientRoom(ticket.id));
          }
        } catch {
          // Ignore invalid subscription attempts
        }
      });
      socket.on('ticket:unsubscribe', (ticketId) => {
        const cleanId = typeof ticketId === 'string' ? ticketId.trim() : '';
        if (cleanId) socket.leave(ticketClientRoom(cleanId));
      });
      socket.on('disconnect', () => {
        if (expiryTimer) {
          clearTimeout(expiryTimer);
          expiryTimer = null;
        }
      });
    } else {
      socket.join('staff:all');
      socket.join(`staff:role:${actor.role}`);
      socket.join(`staff:user:${actor.userId}`);
      socket.on('ticket:subscribe', (ticketId) => {
        const cleanId = typeof ticketId === 'string' ? ticketId.trim() : '';
        if (cleanId) socket.join(ticketStaffRoom(cleanId));
      });
      socket.on('ticket:unsubscribe', (ticketId) => {
        const cleanId = typeof ticketId === 'string' ? ticketId.trim() : '';
        if (cleanId) socket.leave(ticketStaffRoom(cleanId));
      });
    }
  });

  return ioInstance;
}

export async function closeSocketServer() {
  if (!ioInstance) return;
  const active = ioInstance;
  ioInstance = null;
  await new Promise((resolve) => {
    try {
      active.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

async function resolveClientRoomsAndPayload(ticket, { includeComments = true } = {}) {
  const [clients, comments, statusLabel] = await Promise.all([
    getAllClients().catch(() => []),
    includeComments ? getCommentsByTicketId(ticket.id, { includeInternal: false }) : Promise.resolve([]),
    getEntityStatusLabel('ticket', ticket.status || 'open').catch(() => ticket.status || 'Open'),
  ]);
  const matchedClients = findMatchingClientsForTicket(ticket, clients);
  const rooms = matchedClients.map((c) => clientRoom(c.clientCode));
  const sanitized = sanitizeTicketForClient(ticket, { statusLabel, comments });
  return { rooms, sanitized };
}

export async function emitTicketCreated(ticket) {
  if (!ioInstance || !ticket?.id) return;
  try {
    ioInstance.to('staff:all').emit('ticket:created', { ticketId: ticket.id, ticket });
    const { rooms, sanitized } = await resolveClientRoomsAndPayload(ticket);
    const targetRooms = [...new Set([...rooms, ticketClientRoom(ticket.id)])];
    for (const room of targetRooms) {
      ioInstance.to(room).emit('ticket:created', { ticketId: ticket.id, ticket: sanitized });
    }
  } catch {
    // Non-critical socket emission
  }
}

export async function emitTicketUpdated(ticket) {
  if (!ioInstance || !ticket?.id) return;
  try {
    ioInstance
      .to('staff:all')
      .to(ticketStaffRoom(ticket.id))
      .emit('ticket:updated', { ticketId: ticket.id, ticket });

    const { rooms, sanitized } = await resolveClientRoomsAndPayload(ticket);
    const targetRooms = [...new Set([...rooms, ticketClientRoom(ticket.id)])];
    for (const room of targetRooms) {
      ioInstance.to(room).emit('ticket:updated', { ticketId: ticket.id, ticket: sanitized });
    }
  } catch {
    // Non-critical socket emission
  }
}

export async function emitTicketCommentAdded(ticket, comment) {
  if (!ioInstance || !ticket?.id || !comment) return;
  try {
    ioInstance
      .to('staff:all')
      .to(ticketStaffRoom(ticket.id))
      .emit('ticket:comment', { ticketId: ticket.id, comment });

    if (!comment.isInternal) {
      const publicComment = {
        id: comment.id,
        ticketId: comment.ticketId,
        authorName: comment.authorName,
        authorRole: comment.authorRole,
        body: comment.body,
        source: comment.source,
        createdAt: comment.createdAt,
      };
      const { rooms, sanitized } = await resolveClientRoomsAndPayload(ticket);
      const targetRooms = [...new Set([...rooms, ticketClientRoom(ticket.id)])];
      for (const room of targetRooms) {
        ioInstance.to(room).emit('ticket:comment', {
          ticketId: ticket.id,
          comment: publicComment,
          ticket: sanitized,
        });
      }
    }
  } catch {
    // Non-critical socket emission
  }
}

export async function emitTicketDeleted(ticket) {
  if (!ioInstance || !ticket?.id) return;
  try {
    ioInstance.to('staff:all').emit('ticket:deleted', { ticketId: ticket.id });
    const clients = await getAllClients().catch(() => []);
    const matchedClients = findMatchingClientsForTicket(ticket, clients);
    const targetRooms = [
      ...new Set([
        ...matchedClients.map((c) => clientRoom(c.clientCode)),
        ticketClientRoom(ticket.id),
      ]),
    ];
    for (const room of targetRooms) {
      ioInstance.to(room).emit('ticket:deleted', { ticketId: ticket.id });
    }
  } catch {
    // Non-critical socket emission
  }
}
