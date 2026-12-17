import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import { getPool } from '../../config/db.js';
import ticketsRouter from '../../routes/tickets.js';
import notificationsRouter from '../../routes/notifications.js';
import {
  checkEmployeeTicketInactivity,
  clearTicketInactivityAlertHistory,
  formatInactivityDuration,
  isTicketClosedOrResolved,
} from './inactivityMonitorService.js';
import { getStatusesByEntity } from '../../utils/statusStore.js';
import { getAllUsers } from '../../utils/userStore.js';
import {
  deleteTicket,
  findTicketById,
  saveAllTickets,
  updateTicket,
} from '../../utils/ticketStore.js';
import {
  invalidateNotificationCache,
  saveAllNotifications,
} from '../../utils/notificationStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', 'data');

const BACKUP_FILES = [
  'tickets.json',
  'notifications.json',
  'ticket_comments.json',
  'ticket_inactivity_alerts.json',
].map((name) => path.join(DATA_DIR, name));

const fileSnapshots = new Map();
let httpServer = null;
let baseUrl = '';
const createdTicketIds = new Set();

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
      // Ignore cleanup parse warnings
    }
  }
  const restoredNotifsRaw = fileSnapshots.get(path.join(DATA_DIR, 'notifications.json'));
  if (restoredNotifsRaw) {
    try {
      saveAllNotifications(JSON.parse(restoredNotifsRaw), { skipDbSync: true });
    } catch {
      // Ignore cleanup parse warnings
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
    process.env.JWT_SECRET = 'ri_desk_test_secret_key_for_inactivity_suite';
  }
  invalidateNotificationCache();

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/tickets', ticketsRouter);
  app.use('/api/notifications', notificationsRouter);

  httpServer = http.createServer(app);
  await new Promise((resolve) => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  const addr = httpServer.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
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
  invalidateNotificationCache();
});

test('duration formatter and status exclusion helpers behave accurately', () => {
  assert.equal(formatInactivityDuration(24 * 60 * 60 * 1000), '24h');
  assert.equal(
    formatInactivityDuration((25 * 60 + 15) * 60 * 1000),
    '25h 15m'
  );
  assert.equal(
    formatInactivityDuration((49 * 60 + 5) * 60 * 1000),
    '2d 1h (49h)'
  );
  assert.equal(isTicketClosedOrResolved('resolved'), true);
  assert.equal(isTicketClosedOrResolved('Closed'), true);
  assert.equal(isTicketClosedOrResolved('open'), false);
  assert.equal(isTicketClosedOrResolved('in-progress'), false);
});

test('assignment, 24h inactivity alert, admin-only visibility, repeated reminders, activity resets, reassignment, and resolved exclusion', async () => {
  const users = await getAllUsers();
  const adminUser = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  const activeEmployees = users.filter((u) => u.role === 'employee' && u.status !== 'inactive');
  assert.ok(adminUser, 'Requires an active admin user');
  assert.ok(activeEmployees.length >= 2, 'Requires at least two active employee users');
  const primaryEmp = activeEmployees[0];
  const secondaryEmp = activeEmployees[1];

  const activeStatuses = await getStatusesByEntity('ticket', { includeInactive: false });
  const initialStatus =
    activeStatuses.find((s) => String(s.value || '').toLowerCase() === 'open')?.value || 'open';

  const adminToken = signTokenForUser(adminUser.id);
  const emp2Token = signTokenForUser(primaryEmp.id);
  const emp4Token = signTokenForUser(secondaryEmp.id);

  // 1. Create ticket (starts unassigned)
  const createdRes = await apiJson('POST', '/api/tickets', adminToken, {
    subject: 'Settlement webhook failing',
    description: 'Webhook returns 502 intermittently for client checkout',
    priority: 'high',
    category: 'Recharge',
    status: initialStatus,
    client: 'Acme Payments',
    clientMobile: '9988776655',
  });
  assert.equal(createdRes.status, 201);
  const ticketId = createdRes.data.ticket.id;
  createdTicketIds.add(ticketId);

  // Assign ticket to first active employee
  const assignRes = await apiJson('PATCH', `/api/tickets/${ticketId}/assign`, adminToken, {
    employeeId: primaryEmp.id,
  });
  assert.equal(assignRes.status, 200);
  const assignedTicket = assignRes.data.ticket;
  assert.ok(assignedTicket.assignedAt, 'assignedAt must be initialized upon assignment');
  assert.equal(assignedTicket.last_employee_action_at, null);
  assert.equal(assignedTicket.inactivity_alert_count, 0);

  const assignTimeMs = Date.parse(assignedTicket.assignedAt);

  // 2. Check at 23h 59m -> NO alert yet for this ticket
  const before24h = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + (23 * 60 + 59) * 60 * 1000),
  });
  assert.equal(
    before24h.alerts.filter((a) => a.ticketId === ticketId).length,
    0
  );

  // 3. Check at 24h 5m -> Admin-only alert generated with all required details
  const at24h05 = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + (24 * 60 + 5) * 60 * 1000),
  });
  const firstAlert = at24h05.alerts.find((a) => a.ticketId === ticketId);
  assert.ok(firstAlert, 'Expected 24h inactivity alert for assigned ticket');
  assert.equal(firstAlert.recipientRole, 'admin');
  assert.equal(firstAlert.recipientId, 'admins');
  assert.equal(firstAlert.ticketId, ticketId);
  assert.equal(firstAlert.ticketSubject, 'Settlement webhook failing');
  assert.equal(firstAlert.employeeName, primaryEmp.name);
  assert.equal(firstAlert.employeeMobile, primaryEmp.mobileNumber);
  assert.equal(firstAlert.assignedAt, assignedTicket.assignedAt);
  assert.equal(firstAlert.lastEmployeeActionAt, null);
  assert.equal(firstAlert.inactivityDuration, '24h 5m');
  assert.equal(firstAlert.cycleNumber, 1);

  // Verify ONLY Admin receives inactivity alerts via GET /api/notifications
  const adminNotifRes = await apiJson('GET', '/api/notifications', adminToken);
  assert.equal(adminNotifRes.status, 200);
  assert.ok(
    adminNotifRes.data.notifications.some(
      (n) => n.id === firstAlert.id && n.type === 'ticket_inactivity_alert'
    ),
    'Admin must receive inactivity notification'
  );

  const emp2NotifRes = await apiJson('GET', '/api/notifications', emp2Token);
  assert.equal(emp2NotifRes.status, 200);
  assert.equal(
    emp2NotifRes.data.notifications.some((n) => n.type === 'ticket_inactivity_alert'),
    false,
    'Assigned employee must NOT receive admin inactivity alert'
  );

  const emp4NotifRes = await apiJson('GET', '/api/notifications', emp4Token);
  assert.equal(emp4NotifRes.status, 200);
  assert.equal(
    emp4NotifRes.data.notifications.some((n) => n.type === 'ticket_inactivity_alert'),
    false,
    'Other employees must NOT receive admin inactivity alert'
  );

  // Employee cannot mark Admin-only inactivity alert as read
  const empMarkReadRes = await apiJson(
    'PATCH',
    `/api/notifications/${firstAlert.id}/read`,
    emp2Token
  );
  assert.equal(empMarkReadRes.status, 403);

  // Admin can mark the inactivity alert read
  const adminMarkReadRes = await apiJson(
    'PATCH',
    `/api/notifications/${firstAlert.id}/read`,
    adminToken
  );
  assert.equal(adminMarkReadRes.status, 200);
  assert.equal(adminMarkReadRes.data.notification.read, true);

  // 4. Duplicate prevention within the same cycle AND across cache/server restart simulation
  const dupRun1 = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + 30 * 60 * 60 * 1000),
  });
  assert.equal(
    dupRun1.alerts.filter((a) => a.ticketId === ticketId).length,
    0,
    'Must not duplicate alert in cycle 1'
  );

  invalidateNotificationCache();
  const dupRunAfterRestart = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + (47 * 60 + 50) * 60 * 1000),
  });
  assert.equal(
    dupRunAfterRestart.alerts.filter((a) => a.ticketId === ticketId).length,
    0,
    'Must not duplicate cycle 1 alert after restart'
  );

  // 5. Repeated reminder after 48h (next 24h cycle)
  const at48h15 = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + (48 * 60 + 15) * 60 * 1000),
  });
  const secondAlert = at48h15.alerts.find((a) => a.ticketId === ticketId);
  assert.ok(secondAlert, 'Expected second reminder after 48h of continued inactivity');
  assert.equal(secondAlert.cycleNumber, 2);
  assert.equal(secondAlert.inactivityDuration, '2d (48h)');

  const dupRunCycle2 = await checkEmployeeTicketInactivity({
    now: new Date(assignTimeMs + 50 * 60 * 60 * 1000),
  });
  assert.equal(
    dupRunCycle2.alerts.filter((a) => a.ticketId === ticketId).length,
    0,
    'Must not duplicate alert within cycle 2'
  );

  // 6. Verify Dashboard/Ticket-List views & background polling do NOT count as employee action
  const listRes = await apiJson('GET', '/api/tickets', emp2Token);
  assert.equal(listRes.status, 200);
  let stored = await findTicketById(ticketId);
  assert.equal(stored.last_employee_action_at, null, 'GET /api/tickets list must NOT reset timer');

  const bgLogsRes = await apiJson('GET', `/api/tickets/${ticketId}/logs?background=1`, emp2Token);
  assert.equal(bgLogsRes.status, 200);
  stored = await findTicketById(ticketId);
  assert.equal(stored.last_employee_action_at, null, 'Background logs polling must NOT reset timer');

  // Admin opening ticket details must NOT set employee action either
  const adminViewRes = await apiJson('GET', `/api/tickets/${ticketId}`, adminToken);
  assert.equal(adminViewRes.status, 200);
  stored = await findTicketById(ticketId);
  assert.equal(stored.last_employee_action_at, null, 'Admin viewing ticket must NOT reset employee timer');

  // 7. Genuine employee ticket actions reset the 24h timer
  // 7a. Opening ticket details
  const empViewRes = await apiJson('GET', `/api/tickets/${ticketId}`, emp2Token);
  assert.equal(empViewRes.status, 200);
  assert.ok(empViewRes.data.ticket.last_employee_action_at, 'Opening ticket details updates last_employee_action_at');
  assert.equal(empViewRes.data.ticket.inactivity_alert_count, 0);
  assert.equal(empViewRes.data.ticket.last_employee_action_type, 'Opened ticket details');

  // Backdate last_employee_action_at to ensure subsequent action resets cleanly to a newer timestamp
  const olderActionIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  await updateTicket(ticketId, { last_employee_action_at: olderActionIso }, { skipTouchUpdatedAt: true });

  // 7b. Adding a comment
  const commentRes = await apiJson('POST', `/api/tickets/${ticketId}/comments`, emp2Token, {
    comment: 'Checked upstream gateway logs, awaiting merchant response.',
  });
  assert.equal(commentRes.status, 201);
  stored = await findTicketById(ticketId);
  assert.equal(stored.last_employee_action_type, 'Added comment');
  assert.ok(
    Date.parse(stored.last_employee_action_at) > Date.parse(olderActionIso),
    'Adding a comment resets last_employee_action_at'
  );

  // 7c. Changing ticket status
  const statusRes = await apiJson('PATCH', `/api/tickets/${ticketId}`, emp2Token, {
    status: 'in-progress',
  });
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.data.ticket.last_employee_action_type, 'Changed status to In Progress');

  // 7d. Updating ticket priority via PATCH and full edit via PUT
  const priorityRes = await apiJson('PATCH', `/api/tickets/${ticketId}`, emp2Token, {
    priority: 'medium',
  });
  assert.equal(priorityRes.status, 200);
  assert.equal(priorityRes.data.ticket.last_employee_action_type, 'Updated priority');

  const putEditRes = await apiJson('PUT', `/api/tickets/${ticketId}`, emp2Token, {
    subject: 'Settlement webhook failing (investigating)',
    userType: 'client',
    client: 'Acme Payments',
    clientMobile: '9988776655',
    category: 'Recharge',
    priority: 'medium',
    description: 'Webhook returns 502 intermittently - checking merchant IP whitelist',
    assignedToId: primaryEmp.id,
    status: 'in-progress',
  });
  assert.equal(putEditRes.status, 200);
  assert.equal(putEditRes.data.ticket.last_employee_action_type, 'Updated ticket information');

  const actionTimeMs = Date.parse(putEditRes.data.ticket.last_employee_action_at);

  // Check 20h after last employee action -> NO alert
  const check20hAfterAction = await checkEmployeeTicketInactivity({
    now: new Date(actionTimeMs + 20 * 60 * 60 * 1000),
  });
  assert.equal(
    check20hAfterAction.alerts.filter((a) => a.ticketId === ticketId).length,
    0,
    'Should not alert within 24h after genuine employee action'
  );

  // Check 24h 10m after last employee action -> Alert fires WITH lastEmployeeActionAt & type
  const check24hAfterAction = await checkEmployeeTicketInactivity({
    now: new Date(actionTimeMs + (24 * 60 + 10) * 60 * 1000),
  });
  const postActionAlert = check24hAfterAction.alerts.find((a) => a.ticketId === ticketId);
  assert.ok(postActionAlert, 'Alert should fire 24h after latest employee activity');
  assert.equal(
    postActionAlert.lastEmployeeActionAt,
    putEditRes.data.ticket.last_employee_action_at
  );
  assert.equal(postActionAlert.lastEmployeeActionType, 'Updated ticket information');
  assert.equal(postActionAlert.inactivityDuration, '24h 10m');

  // 8. Reassignment resets monitoring for newly assigned employee
  const transferRes = await apiJson('POST', `/api/tickets/${ticketId}/transfer`, emp2Token, {
    transferToId: secondaryEmp.id,
    workLeftDescription: 'Please verify settlement reconciliation report.',
  });
  assert.equal(transferRes.status, 200);
  const reassignedTicket = transferRes.data.ticket;
  assert.equal(reassignedTicket.assignedToId, secondaryEmp.id);
  assert.equal(reassignedTicket.last_employee_action_at, null);
  assert.equal(reassignedTicket.inactivity_alert_count, 0);

  const reassignMs = Date.parse(reassignedTicket.assignedAt);
  const check20hAfterReassign = await checkEmployeeTicketInactivity({
    now: new Date(reassignMs + 20 * 60 * 60 * 1000),
  });
  assert.equal(
    check20hAfterReassign.alerts.filter((a) => a.ticketId === ticketId).length,
    0
  );

  const check24hAfterReassign = await checkEmployeeTicketInactivity({
    now: new Date(reassignMs + (24 * 60 + 2) * 60 * 1000),
  });
  const reassignedAlert = check24hAfterReassign.alerts.find((a) => a.ticketId === ticketId);
  assert.ok(reassignedAlert, 'Expected inactivity alert for newly assigned employee');
  assert.equal(reassignedAlert.employeeName, secondaryEmp.name);
  assert.equal(reassignedAlert.employeeMobile, secondaryEmp.mobileNumber);

  // 9. Resolved and Closed tickets MUST be excluded from inactivity monitoring
  const resolveRes = await apiJson('PATCH', `/api/tickets/${ticketId}`, emp4Token, {
    status: 'resolved',
  });
  assert.equal(resolveRes.status, 200);

  const checkAfterResolve = await checkEmployeeTicketInactivity({
    now: new Date(reassignMs + 120 * 60 * 60 * 1000),
  });
  assert.equal(
    checkAfterResolve.alerts.filter((a) => a.ticketId === ticketId).length,
    0,
    'Resolved tickets must be excluded from inactivity monitoring'
  );

  // Also create/force a ticket with status "closed" directly in store to verify closed exclusion
  const closedRes = await apiJson('POST', '/api/tickets', adminToken, {
    subject: 'Closed ticket exclusion test',
    description: 'Verifying closed status exclusion',
    priority: 'low',
    category: 'Recharge',
    status: initialStatus,
  });
  assert.equal(closedRes.status, 201);
  const closedTicketId = closedRes.data.ticket.id;
  createdTicketIds.add(closedTicketId);

  const pastAssignedIso = new Date(Date.now() - 96 * 60 * 60 * 1000).toISOString();
  await updateTicket(closedTicketId, {
    assignedTo: primaryEmp.name,
    assignedToId: primaryEmp.id,
    assignedEmployeeId: primaryEmp.id,
    assignedAt: pastAssignedIso,
    status: 'closed',
  });

  const checkClosedTicket = await checkEmployeeTicketInactivity({
    now: new Date(),
  });
  assert.equal(
    checkClosedTicket.alerts.filter((a) => a.ticketId === closedTicketId).length,
    0,
    'Closed tickets must be excluded from inactivity monitoring'
  );
});
