import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';

import '../../config/env.js';
import supportRouter from './supportRoutes.js';
import { authenticate } from '../../middleware/verifyToken.js';
import { resetRateLimits } from '../tickets/rateLimiter.js';
import { getAllUsers } from '../../utils/userStore.js';
import { getAllClients } from '../../utils/clientStore.js';
import {
  addTicketWithSequentialId,
  deleteTicket,
} from '../../utils/ticketStore.js';
import {
  buildFiveStageTimeline,
  sanitizeTicketForClient,
} from '../tickets/ticketTimeline.js';
import {
  addClientSupportTicketComment,
  getClientSupportTicketDetail,
  listClientSupportTickets,
  requestClientSupportOtp,
  resetClientSupportOtpStore,
  verifyClientSupportOtp,
} from './supportService.js';
import {
  closeSocketServer,
  emitTicketCommentAdded,
  emitTicketUpdated,
  initSocketServer,
} from '../../utils/socketServer.js';

const createdTicketIds = new Set();
let httpServer = null;
let ioServer = null;
let baseUrl = '';
let prevJwtSecret;

before(async () => {
  prevJwtSecret = process.env.JWT_SECRET;
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_support_center_secret';
  }

  resetRateLimits();
  resetClientSupportOtpStore();

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.get('/api/staff-only', authenticate, (req, res) => {
    res.json({ success: true, user: req.user });
  });
  app.use('/api/support', supportRouter);

  httpServer = http.createServer(app);
  ioServer = initSocketServer(httpServer, {
    allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1'],
  });

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(async () => {
  resetRateLimits();
  resetClientSupportOtpStore();

  for (const id of createdTicketIds) {
    try {
      await deleteTicket(id);
    } catch {
      // Ignore cleanup warnings
    }
  }

  await closeSocketServer();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await new Promise((resolve) => setTimeout(resolve, 100));

  if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = prevJwtSecret;
});

test('buildFiveStageTimeline renders exact 5 stages across open, assigned, in-progress, resolved, and closed', () => {
  const base = {
    id: 'TKT-T1',
    client: 'Acme Recharge',
    createdAt: '2026-12-17T08:00:00.000Z',
    logs: [],
  };

  const unassignedStages = buildFiveStageTimeline({ ...base, status: 'open', isUnassigned: true });
  assert.equal(unassignedStages.length, 5);
  assert.deepEqual(
    unassignedStages.map((s) => s.label),
    ['Ticket Raised', 'Assigned to Employee', 'Under Investigation', 'Resolution', 'Ticket Closed']
  );
  assert.deepEqual(
    unassignedStages.map((s) => s.state),
    ['completed', 'current', 'pending', 'pending', 'pending']
  );

  const investigatingStages = buildFiveStageTimeline({
    ...base,
    status: 'in-progress',
    assignedTo: 'Priya Sharma',
    assignedToId: 2,
    assignedAt: '2026-12-17T08:05:00.000Z',
    last_employee_action_at: '2026-12-17T08:10:00.000Z',
    last_employee_action_type: 'Status updated to in-progress',
  });
  assert.deepEqual(
    investigatingStages.map((s) => s.state),
    ['completed', 'completed', 'current', 'pending', 'pending']
  );

  const resolvedStages = buildFiveStageTimeline({
    ...base,
    status: 'resolved',
    assignedTo: 'Priya Sharma',
    assignedToId: 2,
    resolvedAt: '2026-12-17T09:00:00.000Z',
    resolutionTime: '1h',
  });
  assert.deepEqual(
    resolvedStages.map((s) => s.state),
    ['completed', 'completed', 'completed', 'completed', 'current']
  );

  const closedStages = buildFiveStageTimeline({
    ...base,
    status: 'closed',
    assignedTo: 'Priya Sharma',
    assignedToId: 2,
    resolvedAt: '2026-12-17T09:00:00.000Z',
  });
  assert.deepEqual(
    closedStages.map((s) => s.state),
    ['completed', 'completed', 'completed', 'completed', 'completed']
  );
});

test('sanitizeTicketForClient strips internal comments and internal note logs', () => {
  const ticket = {
    id: 'TKT-SAFE',
    subject: 'Settlement delay',
    category: 'Settlement',
    description: 'Settlement pending since morning',
    priority: 'high',
    status: 'in-progress',
    client: 'Acme Payments',
    clientCode: 'CL900',
    assignedTo: 'Agent One',
    createdAt: '2026-12-17T08:00:00.000Z',
    updatedAt: '2026-12-17T08:15:00.000Z',
    logs: [
      { id: 'l1', action: 'Ticket Created', message: 'Ticket registered', performedBy: 'System' },
      { id: 'l2', action: 'Internal Note', message: 'Secret admin escalate note', performedBy: 'Admin' },
      { id: 'l3', action: 'Comment Added', message: 'Private Admin note', changes: [{ field: 'Internal Note', newValue: 'Private note' }] },
    ],
  };

  const sanitized = sanitizeTicketForClient(ticket, {
    statusLabel: 'In Progress',
    comments: [
      { id: 'c1', ticketId: 'TKT-SAFE', authorName: 'Admin', authorRole: 'admin', body: 'Private debug', isInternal: true },
      { id: 'c2', ticketId: 'TKT-SAFE', authorName: 'Agent One', authorRole: 'employee', body: 'Checking gateway status', isInternal: false },
    ],
  });

  assert.equal(sanitized.comments.length, 1);
  assert.equal(sanitized.comments[0].body, 'Checking gateway status');
  assert.equal(sanitized.logs.length, 1);
  assert.equal(sanitized.logs[0].action, 'Ticket Created');
  assert.equal(sanitized.timeline.length, 5);
});

test('Client Code + registered mobile OTP verification validates inputs, locks out brute-force, and issues scoped JWT', async () => {
  resetClientSupportOtpStore();
  let capturedOtp = '';

  const mockClient = {
    id: 'CLI-9901',
    clientCode: 'CL9901',
    name: 'Kiran Verma',
    companyName: 'Kiran FinTech Pvt Ltd',
    mobileNumber: '9876543210',
    whatsappNumber: '9876543210',
    email: 'kiran@example.com',
    status: 'active',
  };

  const deps = {
    findClientByCode: async (code) =>
      String(code).toUpperCase() === 'CL9901' ? mockClient : null,
    dispatchEventNotification: async (opts) => {
      capturedOtp = opts?.data?.otp || '';
    },
  };

  const badCode = await requestClientSupportOtp({ clientCode: '', mobileNumber: '9876543210' }, { deps });
  assert.equal(badCode.ok, false);
  assert.equal(badCode.statusCode, 400);

  const badMobile = await requestClientSupportOtp({ clientCode: 'CL9901', mobileNumber: '12345' }, { deps });
  assert.equal(badMobile.ok, false);
  assert.equal(badMobile.statusCode, 400);

  // Non-matching mobile still returns neutral 200 without dispatching OTP
  const mismatch = await requestClientSupportOtp({ clientCode: 'CL9901', mobileNumber: '9999999999' }, { deps });
  assert.equal(mismatch.ok, true);
  assert.equal(capturedOtp, '');

  // Matching client code + mobile dispatches 6-digit OTP
  const reqOk = await requestClientSupportOtp({ clientCode: 'cl9901', mobileNumber: '+91 98765-43210' }, { deps });
  assert.equal(reqOk.ok, true);
  assert.equal(reqOk.otp, undefined);
  assert.match(capturedOtp, /^\d{6}$/);

  // Wrong OTP returns 401 and locks after 5 attempts
  for (let i = 0; i < 5; i += 1) {
    const failRes = await verifyClientSupportOtp(
      { clientCode: 'CL9901', mobileNumber: '9876543210', otp: '000000' },
      { deps }
    );
    assert.equal(failRes.ok, false);
    assert.equal(failRes.statusCode, 401);
  }
  const lockedRes = await verifyClientSupportOtp(
    { clientCode: 'CL9901', mobileNumber: '9876543210', otp: capturedOtp },
    { deps }
  );
  assert.equal(lockedRes.ok, false);
  assert.equal(lockedRes.statusCode, 429);

  // Fresh OTP succeeds and issues client_support token
  capturedOtp = '';
  await requestClientSupportOtp({ clientCode: 'CL9901', mobileNumber: '9876543210' }, { deps });
  assert.match(capturedOtp, /^\d{6}$/);

  const verifyOk = await verifyClientSupportOtp(
    { clientCode: 'CL9901', mobileNumber: '9876543210', otp: capturedOtp },
    { deps }
  );
  assert.equal(verifyOk.ok, true);
  assert.equal(verifyOk.client.clientCode, 'CL9901');
  assert.equal(verifyOk.expiresInSeconds, 3600);
  assert.ok(Date.parse(verifyOk.expiresAt) > Date.now());

  const decoded = jwt.verify(verifyOk.token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  assert.equal(decoded.scope, 'client_support');
  assert.equal(decoded.clientCode, 'CL9901');
  assert.equal(decoded.exp - decoded.iat, 3600);

  // Expired client_support session (>1 hour old) is rejected with HTTP 401
  const expiredClientJwt = jwt.sign(
    { scope: 'client_support', clientId: mockClient.id, clientCode: mockClient.clientCode },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: -10 }
  );
  const expiredRes = await fetch(`${baseUrl}/api/support/tickets`, {
    headers: { Authorization: `Bearer ${expiredClientJwt}` },
  });
  assert.equal(expiredRes.status, 401);
});

test('client_support token cannot access Admin/Employee endpoints and client tickets stay strictly isolated', async () => {
  const clientA = {
    id: 'CLI-101',
    clientCode: 'CL101',
    name: 'Client Alpha',
    companyName: 'Alpha Desk',
    mobileNumber: '9811111111',
  };
  const clientB = {
    id: 'CLI-102',
    clientCode: 'CL102',
    name: 'Client Beta',
    companyName: 'Beta Desk',
    mobileNumber: '9822222222',
  };

  const clientJwt = jwt.sign(
    { scope: 'client_support', clientId: clientA.id, clientCode: clientA.clientCode },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1h' }
  );

  // Middleware isolation against staff routes
  const staffRes = await fetch(`${baseUrl}/api/staff-only`, {
    headers: { Authorization: `Bearer ${clientJwt}` },
  });
  assert.equal(staffRes.status, 401);

  // Staff token cannot access Support Center client endpoints
  const users = await getAllUsers();
  const activeStaff = users.find((u) => u.status !== 'inactive');
  if (activeStaff) {
    const staffJwt = jwt.sign(
      { id: activeStaff.id, role: activeStaff.role },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '1h' }
    );
    const supportRes = await fetch(`${baseUrl}/api/support/tickets`, {
      headers: { Authorization: `Bearer ${staffJwt}` },
    });
    assert.equal(supportRes.status, 401);
  }

  const allTickets = [
    {
      id: 'TKT-A1',
      subject: 'Alpha Issue',
      category: 'Recharge',
      status: 'open',
      priority: 'low',
      client: 'Client Alpha',
      clientCode: 'CL101',
      clientMobile: '9811111111',
      assignedToId: 5,
      assignedTo: 'Support Agent',
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T08:00:00.000Z',
      logs: [],
    },
    {
      id: 'TKT-B1',
      subject: 'Beta Confidential Issue',
      category: 'API',
      status: 'in-progress',
      priority: 'high',
      client: 'Client Beta',
      clientCode: 'CL102',
      clientMobile: '9822222222',
      createdAt: '2026-12-17T08:05:00.000Z',
      updatedAt: '2026-12-17T08:05:00.000Z',
      logs: [],
    },
  ];

  const deps = {
    getAllTickets: async () => allTickets,
    getStatusesByEntity: async () => [],
    getCommentsByTicketId: async () => [],
    findTicketById: async (id) => allTickets.find((t) => t.id === id) || null,
    getEntityStatusLabel: async (_e, s) => s,
  };

  const listA = await listClientSupportTickets(clientA, { deps });
  assert.equal(listA.tickets.length, 1);
  assert.equal(listA.tickets[0].id, 'TKT-A1');
  assert.equal(listA.summary.open, 1);

  const crossTenantDetail = await getClientSupportTicketDetail(clientA, 'TKT-B1', { deps });
  assert.equal(crossTenantDetail.ok, false);
  assert.equal(crossTenantDetail.statusCode, 404);

  const ownDetail = await getClientSupportTicketDetail(clientA, 'TKT-A1', { deps });
  assert.equal(ownDetail.ok, true);
  assert.equal(ownDetail.ticket.timeline.length, 5);

  let notified = null;
  let emitted = null;
  const commentOutcome = await addClientSupportTicketComment(
    clientA,
    'TKT-A1',
    { comment: 'Urgent help needed on operator callback.' },
    {
      deps: {
        ...deps,
        addTicketComment: async (payload) => ({
          id: 'cmt-1',
          ...payload,
          createdAt: '2026-12-17T09:15:00.000Z',
        }),
        updateTicket: async (_id, patch) => ({ ...allTickets[0], ...patch }),
        addNotification: async (notif) => {
          notified = notif;
        },
        emitTicketCommentAdded: async (ticket, comment) => {
          emitted = { ticket, comment };
        },
      },
    }
  );

  assert.equal(commentOutcome.ok, true);
  assert.equal(notified?.recipientId, 5);
  assert.equal(notified?.type, 'ticket_comment');
  assert.equal(emitted?.comment?.source, 'support_center');
});

test('Socket.IO rejects unauthenticated handshake and delivers live ticket updates while withholding internal notes', async () => {
  const clients = await getAllClients();
  const realClient = clients.find((c) => c && c.clientCode && c.id);
  assert.ok(realClient, 'Requires at least one client with clientCode in store');

  const now = new Date().toISOString();
  const ticket = await addTicketWithSequentialId((id) => ({
    id,
    subject: 'Socket.IO Realtime Test Ticket',
    category: 'Recharge',
    description: 'Testing realtime events',
    priority: 'medium',
    status: 'open',
    userType: 'client',
    client: realClient.name || 'Client',
    clientId: realClient.id,
    clientCode: realClient.clientCode,
    clientMobile: realClient.mobileNumber || '9876543210',
    companyName: realClient.companyName || '',
    isUnassigned: true,
    createdAt: now,
    updatedAt: now,
    logs: [],
  }));
  createdTicketIds.add(ticket.id);

  // 1. Engine.IO v4 handshake & connect WITHOUT token must receive auth error packet (44...)
  const openRes1 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  assert.equal(openRes1.status, 200);
  const openBody1 = await openRes1.text();
  const sid1 = JSON.parse(openBody1.slice(1)).sid;

  await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid1)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '40',
  });
  const authErrPoll = await fetch(
    `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid1)}`
  );
  const authErrBody = await authErrPoll.text();
  assert.ok(authErrBody.includes('Authentication required'), `Expected auth rejection, got: ${authErrBody}`);

  // 2. Engine.IO v4 connect WITH valid client_support JWT joins client room and receives real-time events
  const clientJwt = jwt.sign(
    { scope: 'client_support', clientId: realClient.id, clientCode: realClient.clientCode },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1h' }
  );

  const openRes2 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  const sid2 = JSON.parse((await openRes2.text()).slice(1)).sid;

  await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid2)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: `40${JSON.stringify({ token: clientJwt })}`,
  });

  const connAckPoll = await fetch(
    `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid2)}`
  );
  const connAckBody = await connAckPoll.text();
  assert.ok(connAckBody.startsWith('40'), `Expected Socket.IO connect ack, got: ${connAckBody}`);

  assert.ok(ioServer, 'Socket.IO server must be initialized');

  // Emit an update + verify Engine.IO poll receives ticket:updated
  const updatePollPromise = fetch(
    `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid2)}`
  ).then((r) => r.text());

  await new Promise((r) => setTimeout(r, 40));
  await emitTicketUpdated({ ...ticket, status: 'in-progress', assignedTo: 'Specialist' });
  const updateFrame = await updatePollPromise;
  assert.ok(updateFrame.includes('ticket:updated'), 'Client socket must receive ticket:updated');

  // Emit an internal note (must NOT be pushed) + a public comment (MUST be pushed)
  const commentPollPromise = fetch(
    `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid2)}`
  ).then((r) => r.text());

  await new Promise((r) => setTimeout(r, 40));
  await emitTicketCommentAdded(ticket, {
    id: 'internal-secret',
    ticketId: ticket.id,
    authorName: 'Admin',
    authorRole: 'admin',
    body: 'TOP_SECRET_INTERNAL_NOTE',
    isInternal: true,
    createdAt: now,
  });
  await emitTicketCommentAdded(ticket, {
    id: 'public-msg',
    ticketId: ticket.id,
    authorName: 'Specialist',
    authorRole: 'employee',
    body: 'We have escalated this with the gateway team.',
    isInternal: false,
    createdAt: now,
  });

  const commentFrame = await commentPollPromise;
  assert.ok(commentFrame.includes('ticket:comment'), 'Client socket must receive public ticket:comment');
  assert.ok(
    !commentFrame.includes('TOP_SECRET_INTERNAL_NOTE'),
    'Client socket must NEVER receive internal notes'
  );
});
