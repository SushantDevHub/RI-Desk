import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import '../config/env.js';
import authRouter from '../routes/auth.js';
import {
  getAllowedOriginList,
  isOriginAllowed,
  resolvePublicAppUrl,
} from '../utils/publicAppUrl.js';
import { resetRateLimits } from '../modules/tickets/rateLimiter.js';
import {
  addClientSupportTicketComment,
  requestClientSupportOtp,
} from '../modules/support/supportService.js';
import { addTicketWithSequentialId, findTicketById, saveAllTickets } from '../utils/ticketStore.js';
import { getAllClients } from '../utils/clientStore.js';
import { getAllUsers, saveAllUsers, findUserById } from '../utils/userStore.js';
import {
  getNotificationsForUser,
  invalidateNotificationCache,
  saveAllNotifications,
} from '../utils/notificationStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const SNAPSHOT_FILES = [
  'users.json',
  'tickets.json',
  'notifications.json',
  'ticket_comments.json',
  'notification_delivery_history.json',
].map((name) => path.join(DATA_DIR, name));

const snapshots = new Map();
let httpServer = null;
let baseUrl = '';

before(async () => {
  for (const filePath of SNAPSHOT_FILES) {
    snapshots.set(
      filePath,
      fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null
    );
  }
  resetRateLimits();
  invalidateNotificationCache();

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  httpServer = http.createServer(app);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(async () => {
  resetRateLimits();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await new Promise((resolve) => setTimeout(resolve, 150));

  for (const [filePath, content] of snapshots.entries()) {
    if (content === null) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } else {
      fs.writeFileSync(filePath, content, 'utf-8');
    }
  }
  // Restore in-memory caches to match restored snapshots
  try {
    const usersRaw = snapshots.get(path.join(DATA_DIR, 'users.json'));
    if (usersRaw) await saveAllUsers(JSON.parse(usersRaw));
    const ticketsRaw = snapshots.get(path.join(DATA_DIR, 'tickets.json'));
    if (ticketsRaw) await saveAllTickets(JSON.parse(ticketsRaw));
    const notifsRaw = snapshots.get(path.join(DATA_DIR, 'notifications.json'));
    if (notifsRaw) saveAllNotifications(JSON.parse(notifsRaw), { skipDbSync: true });
  } catch {
    // Best-effort cache sync
  }
  invalidateNotificationCache();
});

test('publicAppUrl rejects wildcard CORS and untrusted spoofed Origin headers', () => {
  const prevPublic = process.env.PUBLIC_APP_URL;
  const prevAllowed = process.env.ALLOWED_ORIGINS;
  try {
    delete process.env.PUBLIC_APP_URL;
    process.env.ALLOWED_ORIGINS = 'https://desk.example.com, * , https://portal.example.com';

    const list = getAllowedOriginList();
    assert.deepEqual(list, ['https://desk.example.com', 'https://portal.example.com']);
    assert.equal(isOriginAllowed('https://evil.attacker.com', list), false);
    assert.equal(isOriginAllowed('https://portal.example.com', list), true);

    const resolvedSpoof = resolvePublicAppUrl({
      headers: { origin: 'https://evil.attacker.com' },
    });
    assert.equal(resolvedSpoof, 'https://desk.example.com');

    const resolvedAllowed = resolvePublicAppUrl({
      headers: { origin: 'https://portal.example.com' },
    });
    assert.equal(resolvedAllowed, 'https://portal.example.com');

    process.env.PUBLIC_APP_URL = 'https://official.example.com/';
    assert.equal(
      resolvePublicAppUrl({ headers: { origin: 'https://portal.example.com' } }),
      'https://official.example.com'
    );
  } finally {
    if (prevPublic === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = prevPublic;
    if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevAllowed;
  }
});

test('requestClientSupportOtp fails closed when JWT_SECRET is missing', async () => {
  const prevJwt = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    await assert.rejects(
      () =>
        requestClientSupportOtp({
          clientCode: 'CL284',
          mobileNumber: '9876543210',
        }),
      /Server authentication configuration error/i
    );
  } finally {
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
  }
});

test('request-login-otp fails closed when JWT_SECRET is missing', async () => {
  const prevJwt = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    const res = await fetch(`${baseUrl}/api/auth/request-login-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876543210' }),
    });
    assert.equal(res.status, 500);
  } finally {
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
  }
});

test('verify-pin enforces brute-force rate limit and auto-migrates legacy plaintext PINs to bcrypt', async () => {
  resetRateLimits();
  const prevJwt = process.env.JWT_SECRET;
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'ri_desk_test_secret_pin_migration_key';

  try {
    const users = await getAllUsers();
    const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
    assert.ok(admin, 'Requires an admin user');

    const mutatedUsers = users.map((u) =>
      Number(u.id) === Number(admin.id) ? { ...u, pin: '2468' } : u
    );
    await saveAllUsers(mutatedUsers);

    const adminToken = jwt.sign(
      { id: admin.id, role: 'admin', name: admin.name },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '5m' }
    );

    const okRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ securityPin: '2468' }),
    });
    assert.equal(okRes.status, 200);

    const updatedAdmin = await findUserById(admin.id);
    assert.ok(
      updatedAdmin.pin.startsWith('$2a$') || updatedAdmin.pin.startsWith('$2b$'),
      'Legacy plaintext PIN must auto-upgrade to bcrypt hash'
    );
    assert.equal(await bcrypt.compare('2468', updatedAdmin.pin), true);

    // Exhaust sensitiveAccountRateLimiter (10 requests per 15m -> 11th should return 429)
    let got429 = false;
    for (let i = 0; i < 12; i += 1) {
      const attempt = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ securityPin: '0000' }),
      });
      if (attempt.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true, 'Expected HTTP 429 rate limit on repeated verify-pin attempts');
  } finally {
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
    resetRateLimits();
  }
});

test('client public tracking comments notify the assigned employee via recipientId and sequential IDs avoid duplicates', async () => {
  const users = await getAllUsers();
  const activeEmp = users.find((u) => u.role === 'employee' && u.status !== 'inactive');
  assert.ok(activeEmp, 'Requires an active employee');

  const now = new Date().toISOString();
  const t1 = await addTicketWithSequentialId((id) => ({
    id,
    subject: 'Tracking Comment Notification Test',
    category: 'Recharge',
    description: 'Testing public portal comment delivery',
    priority: 'medium',
    status: 'open',
    userType: 'client',
    client: 'Rohan Traders',
    clientMobile: '9876501234',
    assignedTo: activeEmp.name,
    assignedToId: activeEmp.id,
    assignedEmployeeId: activeEmp.id,
    isUnassigned: false,
    createdAt: now,
    updatedAt: now,
    logs: [],
  }));

  const t2 = await addTicketWithSequentialId((id) => ({
    id,
    subject: 'Second Sequential Ticket',
    category: 'Recharge',
    description: 'Ensuring sequential IDs never collide',
    priority: 'low',
    status: 'open',
    userType: 'client',
    client: 'Rohan Traders',
    clientMobile: '9876501234',
    isUnassigned: true,
    createdAt: now,
    updatedAt: now,
    logs: [],
  }));

  assert.notEqual(t1.id, t2.id);
  assert.ok(await findTicketById(t1.id));

  const clients = await getAllClients();
  const sampleClient = clients.find((c) => c && c.clientCode) || {
    id: 'cl-test-1',
    clientCode: 'CL-ROHAN',
    name: 'Rohan',
    companyName: 'Rohan Traders',
    mobileNumber: '9876501234',
  };

  // Update ticket ownership to match client
  t1.clientCode = sampleClient.clientCode;
  t1.clientId = sampleClient.id;
  t1.client = sampleClient.name;
  const all = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'tickets.json'), 'utf-8'));
  const patched = all.map((item) => (item.id === t1.id ? { ...item, ...t1 } : item));
  await saveAllTickets(patched);

  const commentRes = await addClientSupportTicketComment(
    { ...sampleClient, name: 'Rohan' },
    t1.id,
    { comment: 'Please prioritize this UPI settlement issue.' }
  );
  assert.equal(commentRes.ok, true);

  const empNotifs = getNotificationsForUser(activeEmp.id, 'employee');
  const delivered = empNotifs.find(
    (n) => n.type === 'ticket_comment' && String(n.ticketId) === String(t1.id)
  );
  assert.ok(delivered, 'Assigned employee must receive Support Center comment notification');
  assert.equal(Number(delivered.recipientId), Number(activeEmp.id));
  assert.equal(delivered.senderName, 'Rohan');
  assert.equal(delivered.workLeft, 'Please prioritize this UPI settlement issue.');
});
