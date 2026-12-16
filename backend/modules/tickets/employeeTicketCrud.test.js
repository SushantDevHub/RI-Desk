import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import ticketsRouter from '../../routes/tickets.js';
import { getAllUsers } from '../../utils/userStore.js';
import {
  deleteTicket,
  saveAllTickets,
} from '../../utils/ticketStore.js';
import { getStatusesByEntity } from '../../utils/statusStore.js';
import { addTicketComment } from '../../utils/ticketTrackingStore.js';
import { getPool } from '../../config/db.js';
import { clearTicketInactivityAlertHistory } from './inactivityMonitorService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const BACKUP_FILES = [
  'tickets.json',
  'clients.json',
  'notifications.json',
  'ticket_comments.json',
  'ticket_inactivity_alerts.json',
].map((name) => path.join(DATA_DIR, name));

const fileSnapshots = new Map();
const createdTicketIds = new Set();
let httpServer = null;
let baseUrl = '';

function snapshotFiles() {
  for (const filePath of BACKUP_FILES) {
    fileSnapshots.set(
      filePath,
      fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null
    );
  }
}

async function restoreFiles() {
  for (const [filePath, content] of fileSnapshots.entries()) {
    if (content === null) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      fs.writeFileSync(filePath, content, 'utf-8');
    }
  }
  const restoredTicketsRaw = fileSnapshots.get(path.join(DATA_DIR, 'tickets.json'));
  if (restoredTicketsRaw) {
    try {
      await saveAllTickets(JSON.parse(restoredTicketsRaw));
    } catch {
      // Ignore restore warnings
    }
  }
}

function signTokenForUser(id) {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
}

async function apiJson(method, urlPath, token, body = undefined) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  snapshotFiles();
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_employee_ticket_crud';
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/tickets', ticketsRouter);

  httpServer = http.createServer(app);
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${serverAddressPort(httpServer)}`;
});

function serverAddressPort(server) {
  return server.address().port;
}

after(async () => {
  // Wait briefly for any non-blocking ticket sync hooks to settle
  await new Promise((resolve) => setTimeout(resolve, 150));

  const pool = getPool();
  for (const id of createdTicketIds) {
    try {
      await clearTicketInactivityAlertHistory(id);
      await deleteTicket(id);
      if (pool) {
        await pool.execute('DELETE FROM notifications WHERE ticketId = ?', [String(id)]);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await restoreFiles();
});

test('employee full ticket CRUD: create, read, update (full + patch + guardrails), and delete', async () => {
  const users = await getAllUsers();
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  const activeEmployees = users.filter((u) => u.role === 'employee' && u.status !== 'inactive');
  assert.ok(admin, 'Requires an active admin user');
  assert.ok(activeEmployees.length >= 2, 'Requires at least two active employee users');

  const emp1 = activeEmployees[0];
  const emp2 = activeEmployees[1];
  const adminToken = signTokenForUser(admin.id);
  const emp1Token = signTokenForUser(emp1.id);

  const activeStatuses = await getStatusesByEntity('ticket', { includeInactive: false });
  const initialStatus = activeStatuses[0]?.value || 'open';

  // Unauthenticated request rejected
  const unauthCreate = await apiJson('POST', '/api/tickets', null, {
    subject: 'Unauthorized attempt',
    description: 'Should be rejected',
    priority: 'low',
    category: 'Recharge',
    status: initialStatus,
  });
  assert.equal(unauthCreate.status, 401);

  // Employee cannot directly assign ticket on creation
  const badAssignOnCreate = await apiJson('POST', '/api/tickets', emp1Token, {
    subject: 'Direct assignment attempt',
    description: 'Attempting to assign during creation',
    priority: 'medium',
    category: 'Recharge',
    status: initialStatus,
    assignedToId: emp2.id,
  });
  assert.equal(badAssignOnCreate.status, 400);

  // Employee creates a ticket successfully (starts unassigned, createdById === emp1.id)
  const createRes = await apiJson('POST', '/api/tickets', emp1Token, {
    subject: 'Employee created recharge issue',
    description: 'Transaction debited without recharge credit',
    priority: 'medium',
    category: 'Recharge',
    status: initialStatus,
    client: 'Acme Client',
    clientMobile: '9988776655',
    clientEmail: 'acme@example.com',
  });
  assert.equal(createRes.status, 201);
  const createdTicket = createRes.data.ticket;
  assert.ok(createdTicket?.id, 'Created ticket should have an ID');
  createdTicketIds.add(createdTicket.id);
  assert.equal(Number(createdTicket.createdById), Number(emp1.id));
  assert.equal(createdTicket.isUnassigned, true);
  assert.equal(createdTicket.assignedToId, null);
  assert.equal(createdTicket.logs?.[0]?.performedByRole, 'employee');

  // Read: appears in GET /api/tickets and GET /api/tickets/:id for employee
  const listRes = await apiJson('GET', '/api/tickets', emp1Token);
  assert.equal(listRes.status, 200);
  assert.ok(
    listRes.data.tickets.some((t) => String(t.id) === String(createdTicket.id)),
    'Created ticket should be returned in employee GET /api/tickets'
  );

  const detailRes = await apiJson('GET', `/api/tickets/${createdTicket.id}`, emp1Token);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.ticket.id, createdTicket.id);

  // Full Update (PUT /api/tickets/:id) works for employee on self-created ticket
  const putRes = await apiJson('PUT', `/api/tickets/${createdTicket.id}`, emp1Token, {
    subject: 'Updated recharge ticket subject',
    description: 'Updated description from employee side panel',
    priority: 'high',
    category: 'Recharge',
    status: 'in-progress',
    client: 'Acme Updated',
    clientMobile: '9988776644',
    clientEmail: 'updated@example.com',
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.ticket.subject, 'Updated recharge ticket subject');
  assert.equal(putRes.data.ticket.client, 'Acme Updated');
  assert.equal(putRes.data.ticket.priority, 'high');
  assert.equal(putRes.data.ticket.status, 'in-progress');

  // Direct reassignment via PUT by employee remains rejected
  const reassignPutRes = await apiJson('PUT', `/api/tickets/${createdTicket.id}`, emp1Token, {
    subject: 'Reassign attempt',
    description: 'Trying to pass assignedToId directly',
    priority: 'high',
    category: 'Recharge',
    status: 'in-progress',
    assignedToId: emp2.id,
  });
  assert.equal(reassignPutRes.status, 403);

  // Quick update via PATCH works and marks ticket resolved with resolver metadata
  const patchRes = await apiJson('PATCH', `/api/tickets/${createdTicket.id}`, emp1Token, {
    status: 'resolved',
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.ticket.status, 'resolved');
  assert.equal(Number(patchRes.data.ticket.resolvedById), Number(emp1.id));

  // Employee cannot reopen a resolved ticket
  const reopenAttempt = await apiJson('PUT', `/api/tickets/${createdTicket.id}`, emp1Token, {
    subject: 'Attempt reopen',
    description: 'Should reject changing status away from resolved',
    priority: 'high',
    category: 'Recharge',
    status: 'open',
  });
  assert.equal(reopenAttempt.status, 403);

  // Delete: Employee can delete self-created ticket
  const deleteRes = await apiJson('DELETE', `/api/tickets/${createdTicket.id}`, emp1Token);
  assert.equal(deleteRes.status, 200);

  const afterDeleteGet = await apiJson('GET', `/api/tickets/${createdTicket.id}`, emp1Token);
  assert.equal(afterDeleteGet.status, 404);

  // Isolation: Admin creates ticket and assigns to emp2 -> emp1 gets 404 on CRUD
  const adminTicketRes = await apiJson('POST', '/api/tickets', adminToken, {
    subject: 'Admin exclusive ticket',
    description: 'Assigned strictly to employee 2',
    priority: 'low',
    category: 'Recharge',
    status: initialStatus,
  });
  assert.equal(adminTicketRes.status, 201);
  const emp2TicketId = adminTicketRes.data.ticket.id;
  createdTicketIds.add(emp2TicketId);

  const assignRes = await apiJson('PATCH', `/api/tickets/${emp2TicketId}/assign`, adminToken, {
    employeeId: emp2.id,
  });
  assert.equal(assignRes.status, 200);

  const emp1GetOther = await apiJson('GET', `/api/tickets/${emp2TicketId}`, emp1Token);
  assert.equal(emp1GetOther.status, 404);

  const emp1PutOther = await apiJson('PUT', `/api/tickets/${emp2TicketId}`, emp1Token, {
    subject: 'Unauthorized edit',
    description: 'Should be 404',
    priority: 'low',
    category: 'Recharge',
    status: initialStatus,
  });
  assert.equal(emp1PutOther.status, 404);

  const emp1DeleteOther = await apiJson('DELETE', `/api/tickets/${emp2TicketId}`, emp1Token);
  assert.equal(emp1DeleteOther.status, 404);

  // Employee creates a ticket directly with status 'resolved' -> populates resolver metadata
  const createResolvedRes = await apiJson('POST', '/api/tickets', emp1Token, {
    subject: 'Immediately resolved walk-in query',
    description: 'Resolved by employee at creation time',
    priority: 'low',
    category: 'Recharge',
    status: 'resolved',
  });
  assert.equal(createResolvedRes.status, 201);
  const resolvedTicket = createResolvedRes.data.ticket;
  createdTicketIds.add(resolvedTicket.id);
  assert.equal(resolvedTicket.status, 'resolved');
  assert.ok(resolvedTicket.resolvedAt, 'resolvedAt should be set when created as resolved');
  assert.equal(resolvedTicket.resolution, '< 1 min');
  assert.equal(Number(resolvedTicket.resolvedById), Number(emp1.id));

  // Admin creates a ticket and assigns to emp1 -> emp1 can full-edit via PUT /api/tickets/:id
  const emp1AssignedCreate = await apiJson('POST', '/api/tickets', adminToken, {
    subject: 'Admin ticket for employee 1',
    description: 'Initial admin description',
    priority: 'medium',
    category: 'Recharge',
    status: initialStatus,
  });
  assert.equal(emp1AssignedCreate.status, 201);
  const emp1TicketId = emp1AssignedCreate.data.ticket.id;
  createdTicketIds.add(emp1TicketId);

  const assignToEmp1Res = await apiJson('PATCH', `/api/tickets/${emp1TicketId}/assign`, adminToken, {
    employeeId: emp1.id,
  });
  assert.equal(assignToEmp1Res.status, 200);

  const emp1PutAssigned = await apiJson('PUT', `/api/tickets/${emp1TicketId}`, emp1Token, {
    subject: 'Employee updated assigned ticket',
    description: 'Full details updated by assigned employee',
    priority: 'high',
    category: 'Recharge',
    status: 'in-progress',
    client: 'Assigned Client Name',
    assignedToId: emp1.id,
  });
  assert.equal(emp1PutAssigned.status, 200);
  assert.equal(emp1PutAssigned.data.ticket.subject, 'Employee updated assigned ticket');
  assert.equal(emp1PutAssigned.data.ticket.client, 'Assigned Client Name');
  assert.equal(Number(emp1PutAssigned.data.ticket.assignedToId), Number(emp1.id));

  // Ticket logs endpoint returns client comments and excludes internal notes for employees
  await addTicketComment({
    ticketId: emp1TicketId,
    authorName: 'Assigned Client Name',
    authorRole: 'client',
    body: 'Please expedite this ticket.',
    isInternal: false,
    source: 'tracking_portal',
  });
  await addTicketComment({
    ticketId: emp1TicketId,
    authorName: admin.name || 'Admin',
    authorRole: 'admin',
    authorId: admin.id,
    body: 'Private escalation note',
    isInternal: true,
    source: 'dashboard',
  });

  const adminLogsRes = await apiJson('GET', `/api/tickets/${emp1TicketId}/logs`, adminToken);
  assert.equal(adminLogsRes.status, 200);
  assert.equal(adminLogsRes.data.comments.length, 2);
  assert.ok(
    adminLogsRes.data.comments.some(
      (c) => c.authorRole === 'client' && c.body === 'Please expedite this ticket.'
    )
  );

  const emp1LogsRes = await apiJson('GET', `/api/tickets/${emp1TicketId}/logs`, emp1Token);
  assert.equal(emp1LogsRes.status, 200);
  assert.equal(emp1LogsRes.data.comments.length, 1);
  assert.equal(emp1LogsRes.data.comments[0].authorRole, 'client');
  assert.equal(emp1LogsRes.data.comments[0].body, 'Please expedite this ticket.');
});
