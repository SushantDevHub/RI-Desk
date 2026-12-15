import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';
import { getAllUsersSync } from './userStore.js';
import { getAllClientsSync } from './clientStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const NOTIFICATIONS_FILE = path.join(DATA_DIR, 'notifications.json');
const MOBILE_NOTIFICATIONS_FILE = path.join(DATA_DIR, 'mobile_notifications.json');

let cachedNotifications = null;

export function invalidateNotificationCache() {
  cachedNotifications = null;
}

function safeJsonParse(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) ?? fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

const CORE_NOTIF_KEYS = new Set([
  'id',
  'type',
  'channel',
  'recipientRole',
  'recipientId',
  'recipientName',
  'senderId',
  'senderName',
  'senderRole',
  'ticketId',
  'ticketNumber',
  'ticketSubject',
  'title',
  'message',
  'workLeft',
  'clientName',
  'contactInfo',
  'read',
  'readBy',
  'readAt',
  'createdAt',
]);

function extractNotifMetadata(n = {}) {
  const meta = {};
  for (const [k, v] of Object.entries(n)) {
    if (!CORE_NOTIF_KEYS.has(k) && v !== undefined) {
      meta[k] = v;
    }
  }
  return meta;
}

function mapNotificationDbRow(row) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata, {});
  const readBy = safeJsonParse(row.readBy, []);
  return {
    ...meta,
    id: String(row.id),
    type: row.type || 'general',
    channel: row.channel || 'app',
    recipientRole: row.recipientRole || '',
    recipientId:
      row.recipientId === null || row.recipientId === undefined
        ? null
        : /^\d+$/.test(String(row.recipientId))
        ? Number(row.recipientId)
        : String(row.recipientId),
    recipientName: row.recipientName || '',
    senderId:
      row.senderId === null || row.senderId === undefined
        ? null
        : /^\d+$/.test(String(row.senderId))
        ? Number(row.senderId)
        : String(row.senderId),
    senderName: row.senderName || '',
    senderRole: row.senderRole || '',
    ticketId: row.ticketId ?? null,
    ticketNumber: row.ticketNumber ?? null,
    ticketSubject: row.ticketSubject || '',
    title: row.title || '',
    message: row.message ?? '',
    workLeft: row.workLeft ?? '',
    clientName: row.clientName || '',
    contactInfo: row.contactInfo || '',
    read: Boolean(row.readFlag),
    readBy: Array.isArray(readBy) ? readBy.map(String) : [],
    ...(row.readAt ? { readAt: row.readAt } : {}),
    createdAt: row.createdAt || new Date().toISOString(),
  };
}

function buildNotificationDbParams(n) {
  return [
    String(n.id),
    String(n.type || 'general').slice(0, 64),
    String(n.channel || getNotificationChannel(n)).slice(0, 32),
    String(n.recipientRole || '').slice(0, 32),
    n.recipientId !== undefined && n.recipientId !== null ? String(n.recipientId).slice(0, 64) : null,
    String(n.recipientName || '').slice(0, 255),
    n.senderId !== undefined && n.senderId !== null ? String(n.senderId).slice(0, 64) : null,
    String(n.senderName || '').slice(0, 255),
    String(n.senderRole || '').slice(0, 32),
    n.ticketId !== undefined && n.ticketId !== null ? String(n.ticketId).slice(0, 64) : null,
    n.ticketNumber !== undefined && n.ticketNumber !== null ? String(n.ticketNumber).slice(0, 64) : null,
    String(n.ticketSubject || '').slice(0, 500),
    String(n.title || '').slice(0, 500),
    n.message ?? '',
    n.workLeft ?? '',
    String(n.clientName || '').slice(0, 255),
    String(n.contactInfo || '').slice(0, 255),
    JSON.stringify(extractNotifMetadata(n)),
    n.read ? 1 : 0,
    JSON.stringify(Array.isArray(n.readBy) ? n.readBy : []),
    n.readAt ? String(n.readAt).slice(0, 64) : null,
    String(n.createdAt || new Date().toISOString()).slice(0, 64),
  ];
}

async function upsertNotificationInDb(pool, n) {
  if (!pool || !n?.id) return;
  await pool.execute(
    `INSERT INTO notifications
      (id, type, channel, recipientRole, recipientId, recipientName,
       senderId, senderName, senderRole, ticketId, ticketNumber, ticketSubject,
       title, message, workLeft, clientName, contactInfo, metadata,
       readFlag, readBy, readAt, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      type = VALUES(type),
      channel = VALUES(channel),
      recipientRole = VALUES(recipientRole),
      recipientId = VALUES(recipientId),
      recipientName = VALUES(recipientName),
      senderId = VALUES(senderId),
      senderName = VALUES(senderName),
      senderRole = VALUES(senderRole),
      ticketId = VALUES(ticketId),
      ticketNumber = VALUES(ticketNumber),
      ticketSubject = VALUES(ticketSubject),
      title = VALUES(title),
      message = VALUES(message),
      workLeft = VALUES(workLeft),
      clientName = VALUES(clientName),
      contactInfo = VALUES(contactInfo),
      metadata = VALUES(metadata),
      readFlag = VALUES(readFlag),
      readBy = VALUES(readBy),
      readAt = VALUES(readAt)`,
    buildNotificationDbParams(n)
  );
}

export async function hydrateNotificationsFromDB() {
  const pool = getPool();
  if (!pool) return getAllNotifications();

  ensureFile();
  try {
    const raw = fs.readFileSync(NOTIFICATIONS_FILE, 'utf-8');
    const jsonItems = JSON.parse(raw);
    if (Array.isArray(jsonItems)) {
      for (const n of jsonItems) {
        if (!n?.id) continue;
        await pool.execute(
          `INSERT IGNORE INTO notifications
            (id, type, channel, recipientRole, recipientId, recipientName,
             senderId, senderName, senderRole, ticketId, ticketNumber, ticketSubject,
             title, message, workLeft, clientName, contactInfo, metadata,
             readFlag, readBy, readAt, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          buildNotificationDbParams(n)
        );
      }
    }
  } catch (err) {
    console.warn('[Notifications DB Backfill] Warning:', err.message);
  }

  try {
    const [rows] = await pool.query('SELECT * FROM notifications ORDER BY createdAt DESC');
    const mapped = rows.map(mapNotificationDbRow).filter(Boolean);
    cachedNotifications = mapped;
    fs.writeFileSync(NOTIFICATIONS_FILE, JSON.stringify(mapped, null, 2));
    return mapped;
  } catch (err) {
    console.warn('[Notifications DB Hydrate] Warning:', err.message);
    return getAllNotifications();
  }
}

function ensureFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(NOTIFICATIONS_FILE)) {
    fs.writeFileSync(NOTIFICATIONS_FILE, '[]');
  }

  if (!fs.existsSync(MOBILE_NOTIFICATIONS_FILE)) {
    fs.writeFileSync(MOBILE_NOTIFICATIONS_FILE, '[]');
  }
}

export function getAllNotifications() {
  if (Array.isArray(cachedNotifications)) {
    return cachedNotifications;
  }
  ensureFile();
  try {
    const raw = fs.readFileSync(NOTIFICATIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    cachedNotifications = Array.isArray(parsed) ? parsed : [];
    return cachedNotifications;
  } catch {
    return [];
  }
}

export function saveAllNotifications(items, options = {}) {
  const normalized = Array.isArray(items) ? items : [];
  cachedNotifications = normalized;
  ensureFile();
  fs.writeFileSync(NOTIFICATIONS_FILE, JSON.stringify(normalized, null, 2));

  if (!options.skipDbSync) {
    const pool = getPool();
    if (pool) {
      Promise.all(normalized.slice(0, 50).map((n) => upsertNotificationInDb(pool, n))).catch(
        (err) => console.error('[Notifications DB Sync Error]:', err.message)
      );
    }
  }
}

export function getAllMobileNotifications() {
  ensureFile();
  try {
    const raw = fs.readFileSync(MOBILE_NOTIFICATIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAllMobileNotifications(items) {
  ensureFile();
  fs.writeFileSync(MOBILE_NOTIFICATIONS_FILE, JSON.stringify(items, null, 2));
}

export function getMobileNotificationsHistory() {
  const all = getAllMobileNotifications();
  return all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function deleteMobileNotification(id) {
  const all = getAllMobileNotifications();
  const index = all.findIndex((m) => String(m.id) === String(id));
  if (index === -1) return false;
  all.splice(index, 1);
  saveAllMobileNotifications(all);
  return true;
}

/**
 * Identify notification channel ('whatsapp' | 'email' | 'app').
 */
export function getNotificationChannel(n) {
  const ch = String(n?.channel || '').trim().toLowerCase();
  if (ch === 'whatsapp' || ch === 'email') return ch;
  const t = String(n?.type || '').trim().toLowerCase();
  if (t === 'whatsapp_notification') return 'whatsapp';
  if (t === 'email_notification') return 'email';
  return 'app';
}

export function isChannelNotification(n, channel) {
  return getNotificationChannel(n) === channel;
}

/**
 * Check if a user is an authorized recipient for a WhatsApp/Email channel notification.
 */
export function isChannelRecipient(n, userId, userRole = 'employee') {
  const normUserId = String(userId || '').trim();
  const normRole = String(userRole || '').trim().toLowerCase();

  // Senders must never receive notifications or unread counts for WhatsApp/Email messages they sent
  if (
    normUserId &&
    n.senderId !== undefined &&
    n.senderId !== null &&
    String(n.senderId) === normUserId
  ) {
    return false;
  }

  // When a specific recipientId is targeted, only that receiver gets the notification and count
  if (
    n.recipientId !== undefined &&
    n.recipientId !== null &&
    String(n.recipientId).trim() !== ''
  ) {
    const targetIdLower = String(n.recipientId).trim().toLowerCase();
    if (targetIdLower === 'all') return true;
    if (targetIdLower === 'employees') return normRole === 'employee';
    return String(n.recipientId) === normUserId;
  }

  // Fallback role-based targeting when no specific recipientId was set
  const targetRole = String(n.recipientRole || '').trim().toLowerCase();
  if (targetRole === 'all') {
    return true;
  }
  if (normRole === 'admin') {
    return !targetRole || targetRole === 'admin' || targetRole === 'admins';
  }
  if (targetRole === 'employee' || targetRole === 'employees') {
    return normRole === 'employee';
  }

  return false;
}

/**
 * Check if a user is the authorized receiver for an in-app notification.
 * Only the targeted recipient receives notifications and unread counts (never the sender).
 */
export function isUserRecipient(n, userId, userRole = 'employee') {
  const normUserId = String(userId || '').trim();
  const normRole = String(userRole || '').trim().toLowerCase();

  // Inactivity alerts are strictly Admin-only
  if (n?.type === 'ticket_inactivity_alert') {
    return normRole === 'admin';
  }

  // Senders must never receive notifications or unread counts for actions they triggered
  if (
    normUserId &&
    n.senderId !== undefined &&
    n.senderId !== null &&
    String(n.senderId) === normUserId
  ) {
    return false;
  }

  // If directly targeted by recipientId
  if (
    n.recipientId !== undefined &&
    n.recipientId !== null &&
    String(n.recipientId).trim() !== ''
  ) {
    const targetLower = String(n.recipientId).trim().toLowerCase();
    if (targetLower === 'all') return true;
    if (targetLower === 'admin' || targetLower === 'admins') return normRole === 'admin';
    if (targetLower === 'employees') return normRole === 'employee';
    if (targetLower === 'clients') return normRole === 'client';
    return String(n.recipientId) === normUserId;
  }

  // If specific targetId is set
  if (n.targetId !== undefined && n.targetId !== null && String(n.targetId).trim() !== '') {
    return String(n.targetId) === normUserId;
  }

  if (n.recipientRole && String(n.recipientRole).trim().toLowerCase() === 'admin') {
    return normRole === 'admin';
  }

  // Broadcast mobile notifications
  if (n.type === 'mobile_notification') {
    const target = String(n.target || n.recipientType || '').toLowerCase();
    if (target === 'all' || target === 'all users') {
      return true;
    }
    if (target === 'employees' || target === 'employee') {
      return normRole === 'employee';
    }
    if (target === 'clients' || target === 'client') {
      return normRole === 'client';
    }
  }

  return false;
}

/**
 * Check if a notification is read by the specific user.
 */
function isNotificationReadByUser(n, userId) {
  if (Array.isArray(n.readBy) && n.readBy.map(String).includes(String(userId))) {
    return true;
  }
  // If legacy read is true and no readBy array is present
  if (n.read && (!n.readBy || n.readBy.length === 0)) {
    return true;
  }
  return false;
}

function formatNotificationForUser(n, userId, allUsers) {
  let resolvedRecipientName = n.recipientName;
  if (!resolvedRecipientName && n.recipientId) {
    resolvedRecipientName = allUsers.find((u) => String(u.id) === String(n.recipientId))?.name || '';
  }
  let resolvedSenderName = n.senderName;
  if (!resolvedSenderName && n.senderId) {
    resolvedSenderName = allUsers.find((u) => String(u.id) === String(n.senderId))?.name || 'A team member';
  }

  return {
    ...n,
    channel: getNotificationChannel(n),
    recipientName: resolvedRecipientName,
    senderName: resolvedSenderName,
    read: isNotificationReadByUser(n, userId),
  };
}

export function getNotificationsForUser(userId, userRole = 'employee') {
  const allUsers = getAllUsersSync();
  const all = getAllNotifications();
  return all
    .filter((n) => getNotificationChannel(n) === 'app' && isUserRecipient(n, userId, userRole))
    .map((n) => formatNotificationForUser(n, userId, allUsers))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function getUnreadCountForUser(userId, userRole = 'employee') {
  const all = getAllNotifications();
  return all.filter(
    (n) =>
      getNotificationChannel(n) === 'app' &&
      isUserRecipient(n, userId, userRole) &&
      !isNotificationReadByUser(n, userId)
  ).length;
}

export function getChannelNotificationsForUser(userId, userRole = 'employee', channel) {
  const normChannel = String(channel || '').toLowerCase();
  if (normChannel !== 'whatsapp' && normChannel !== 'email') return [];
  const allUsers = getAllUsersSync();
  const all = getAllNotifications();
  return all
    .filter((n) => isChannelNotification(n, normChannel) && isChannelRecipient(n, userId, userRole))
    .map((n) => formatNotificationForUser(n, userId, allUsers))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function getChannelUnreadCountForUser(userId, userRole = 'employee', channel) {
  const normChannel = String(channel || '').toLowerCase();
  if (normChannel !== 'whatsapp' && normChannel !== 'email') return 0;
  const all = getAllNotifications();
  return all.filter(
    (n) =>
      isChannelNotification(n, normChannel) &&
      isChannelRecipient(n, userId, userRole) &&
      !isNotificationReadByUser(n, userId)
  ).length;
}

export function getChannelNotificationsForAdmin(userId, channel) {
  return getChannelNotificationsForUser(userId, 'admin', channel);
}

export function getChannelUnreadCountForAdmin(userId, channel) {
  return getChannelUnreadCountForUser(userId, 'admin', channel);
}

export function createChannelNotification({
  channel,
  senderId = null,
  senderName = '',
  senderRole = 'employee',
  recipientId = null,
  recipientName = 'Admin',
  recipientRole = '',
  ticketId = null,
  ticketNumber = null,
  ticketSubject = '',
  title = '',
  message = '',
  contactInfo = '',
  clientName = '',
}) {
  const normChannel = String(channel || '').trim().toLowerCase();
  if (normChannel !== 'whatsapp' && normChannel !== 'email') {
    throw new Error('Notification channel must be "whatsapp" or "email".');
  }

  const allUsers = getAllUsersSync();
  const resolvedSenderName =
    senderName ||
    allUsers.find((u) => String(u.id) === String(senderId))?.name ||
    'Team Member';

  const matchedRecipient = recipientId
    ? allUsers.find((u) => String(u.id) === String(recipientId))
    : null;
  const isAdminSender = String(senderRole || '').trim().toLowerCase() === 'admin';
  const safeRecipientId =
    !isAdminSender && matchedRecipient && String(matchedRecipient.role || '').toLowerCase() !== 'admin'
      ? null
      : recipientId || null;
  const resolvedRecipientRole =
    String(recipientRole || '').trim().toLowerCase() ||
    String(matchedRecipient?.role || 'admin').trim().toLowerCase();

  const cleanTitle =
    String(title || '').trim() ||
    (normChannel === 'whatsapp'
      ? `WhatsApp Query${ticketNumber || ticketId ? ` on Ticket #${ticketNumber || ticketId}` : ''}`
      : `Email Query${ticketNumber || ticketId ? ` on Ticket #${ticketNumber || ticketId}` : ''}`);

  const cleanMessage = String(message || '').trim();
  const all = getAllNotifications();
  const newNotif = {
    id: `notif_${normChannel}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type: `${normChannel}_notification`,
    channel: normChannel,
    recipientRole: isAdminSender ? resolvedRecipientRole || 'admin' : 'admin',
    recipientId: safeRecipientId,
    recipientName: recipientName || matchedRecipient?.name || 'Admin',
    senderId: senderId || null,
    senderName: resolvedSenderName,
    senderRole: senderRole || 'employee',
    ticketId: ticketId || null,
    ticketNumber: ticketNumber || ticketId || null,
    ticketSubject: ticketSubject || '',
    clientName: clientName || '',
    contactInfo: contactInfo || '',
    title: cleanTitle,
    message: cleanMessage,
    read: false,
    readBy: [],
    createdAt: new Date().toISOString(),
  };

  all.unshift(newNotif);
  saveAllNotifications(all);
  return newNotif;
}

export function addNotification({
  recipientId,
  recipientName,
  senderId,
  senderName,
  ticketId,
  ticketNumber,
  ticketSubject,
  workLeft,
  type = 'ticket_transferred',
}) {
  // Prevent sending notification to oneself if direct recipient
  if (recipientId && String(recipientId) === String(senderId)) {
    return null;
  }

  const allUsers = getAllUsersSync();
  const resolvedRecipientName =
    recipientName ||
    allUsers.find((u) => String(u.id) === String(recipientId))?.name ||
    '';

  const resolvedSenderName =
    senderName ||
    allUsers.find((u) => String(u.id) === String(senderId))?.name ||
    'A team member';

  const all = getAllNotifications();
  const newNotif = {
    id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type,
    recipientId,
    recipientName: resolvedRecipientName,
    senderId,
    senderName: resolvedSenderName,
    ticketId,
    ticketNumber: ticketNumber || ticketId,
    ticketSubject: ticketSubject || 'Ticket',
    workLeft: workLeft || '',
    read: false,
    readBy: senderId ? [String(senderId)] : [],
    createdAt: new Date().toISOString(),
  };

  all.unshift(newNotif);
  saveAllNotifications(all);
  return newNotif;
}

/**
 * Create an Admin-only 24-hour employee inactivity alert notification.
 */
export async function addInactivityAlertNotification({
  ticketId,
  ticketNumber = null,
  ticketSubject = 'Support Ticket',
  employeeId = null,
  employeeName = 'Assigned Employee',
  employeeMobile = '',
  assignedAt = null,
  lastEmployeeActionAt = null,
  lastEmployeeActionType = null,
  inactivityMs = 0,
  inactivityDuration = '24h',
  cycleStartAt = null,
  cycleNumber = 1,
  nowIso = new Date().toISOString(),
}) {
  const all = getAllNotifications();
  const safeNum = ticketNumber || ticketId;
  const cleanSubject = String(ticketSubject || 'Support Ticket').trim().slice(0, 300);
  const cleanEmpName = String(employeeName || 'Assigned Employee').trim().slice(0, 150);
  const cleanEmpMobile = String(employeeMobile || '').trim().slice(0, 32);

  const newNotif = {
    id: `notif_inactivity_${ticketId}_c${cycleNumber}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type: 'ticket_inactivity_alert',
    channel: 'app',
    recipientRole: 'admin',
    recipientId: 'admins',
    recipientName: 'Admin',
    senderId: null,
    senderName: 'Inactivity Monitor',
    senderRole: 'system',
    ticketId: String(ticketId),
    ticketNumber: String(safeNum),
    ticketSubject: cleanSubject,
    employeeId: employeeId !== null && employeeId !== undefined ? Number(employeeId) : null,
    employeeName: cleanEmpName,
    employeeMobile: cleanEmpMobile,
    assignedAt: assignedAt || null,
    lastEmployeeActionAt: lastEmployeeActionAt || null,
    lastEmployeeActionType: lastEmployeeActionType || null,
    inactivityMs: Number.isFinite(Number(inactivityMs)) ? Number(inactivityMs) : 0,
    inactivityDuration: String(inactivityDuration || '24h'),
    cycleStartAt: cycleStartAt || assignedAt || null,
    cycleNumber: Number(cycleNumber) || 1,
    title: `Inactivity Alert: #${safeNum} (${inactivityDuration} idle)`,
    message: `Assigned employee ${cleanEmpName}${cleanEmpMobile ? ` (${cleanEmpMobile})` : ''} has not acted on ticket #${safeNum} for ${inactivityDuration}.`,
    read: false,
    readBy: [],
    createdAt: nowIso,
  };

  const next = [newNotif, ...all];
  saveAllNotifications(next, { skipDbSync: true });
  const pool = getPool();
  if (pool) {
    await upsertNotificationInDb(pool, newNotif);
  }
  return newNotif;
}

/**
 * Dispatch Mobile Push Notification to Clients, Employees, All Users, or specific individual.
 */
export function sendMobileNotification({
  target = 'All Users',
  targetId = null,
  targetName = null,
  title = '',
  message = '',
  priority = 'Normal',
  senderId = 'admin',
  senderName = 'Admin User',
  senderRole = 'admin',
  ticketId = null,
  ticketNumber = null,
}) {
  ensureFile();

  const trimmedMessage = String(message || '').trim();
  if (!trimmedMessage) {
    throw new Error('Notification message is required.');
  }

  const cleanTitle = String(title || '').trim() ||
    (trimmedMessage.length > 50 ? `${trimmedMessage.slice(0, 47)}...` : trimmedMessage);

  // Calculate recipients
  const allUsers = getAllUsersSync();
  const allClients = getAllClientsSync();
  const employees = allUsers.filter((u) => u.role === 'employee' && u.status !== 'inactive');

  let deliveredCount = 0;
  let recipientsSummary = '';
  const normTarget = String(target || 'All Users').trim();

  if (targetId) {
    // Specific client or employee
    deliveredCount = 1;
    recipientsSummary = targetName || `Specific Recipient (${targetId})`;
  } else if (normTarget.toLowerCase() === 'employees') {
    deliveredCount = employees.length;
    recipientsSummary = `${employees.length} Employee${employees.length === 1 ? '' : 's'}`;
  } else if (normTarget.toLowerCase() === 'clients') {
    deliveredCount = allClients.length;
    recipientsSummary = `${allClients.length} Client${allClients.length === 1 ? '' : 's'}`;
  } else {
    // All Users
    deliveredCount = employees.length + allClients.length;
    recipientsSummary = `All Users (${employees.length} Employees & ${allClients.length} Clients)`;
  }

  const timestamp = new Date().toISOString();
  const mobileNotifId = `mob_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  // 1. Create Broadcast entry in mobile_notifications.json
  const mobileBroadcastEntry = {
    id: mobileNotifId,
    title: cleanTitle,
    message: trimmedMessage,
    target: normTarget,
    targetId: targetId || null,
    targetName: targetName || normTarget,
    priority: priority || 'Normal',
    senderId,
    senderName,
    senderRole,
    ticketId: ticketId || null,
    ticketNumber: ticketNumber || null,
    status: 'Delivered',
    channel: 'mobile_push',
    deliveredCount,
    recipientsSummary,
    time: 'Just now',
    createdAt: timestamp,
  };

  const mobileHistory = getAllMobileNotifications();
  mobileHistory.unshift(mobileBroadcastEntry);
  saveAllMobileNotifications(mobileHistory);

  // 2. Create in-app notification entry in notifications.json for active in-app delivery
  const inAppNotifEntry = {
    id: `notif_${mobileNotifId}`,
    type: 'mobile_notification',
    mobileNotifId,
    title: cleanTitle,
    message: trimmedMessage,
    target: normTarget,
    targetId: targetId || null,
    targetName: targetName || normTarget,
    priority: priority || 'Normal',
    recipientType: targetId
      ? 'individual'
      : normTarget.toLowerCase() === 'employees'
      ? 'employee'
      : normTarget.toLowerCase() === 'clients'
      ? 'client'
      : 'all',
    recipientId: targetId || (normTarget.toLowerCase() === 'employees' ? 'employees' : normTarget.toLowerCase() === 'clients' ? 'clients' : 'all'),
    senderId,
    senderName,
    senderRole,
    ticketId: ticketId || null,
    ticketNumber: ticketNumber || null,
    read: false,
    readBy: [],
    createdAt: timestamp,
  };

  const notifications = getAllNotifications();
  notifications.unshift(inAppNotifEntry);
  saveAllNotifications(notifications);

  return {
    broadcast: mobileBroadcastEntry,
    inAppNotification: inAppNotifEntry,
  };
}

export function markNotificationRead(notificationId, userId) {
  const all = getAllNotifications();
  const index = all.findIndex((n) => String(n.id) === String(notificationId));

  if (index === -1) return null;

  const item = all[index];
  const readBy = Array.isArray(item.readBy) ? [...item.readBy] : [];
  if (!readBy.map(String).includes(String(userId))) {
    readBy.push(String(userId));
  }

  const updatedItem = {
    ...item,
    read: true,
    readBy,
    readAt: new Date().toISOString(),
  };
  all[index] = updatedItem;

  saveAllNotifications(all, { skipDbSync: true });
  const pool = getPool();
  if (pool) {
    upsertNotificationInDb(pool, updatedItem).catch((err) =>
      console.error('[Notifications DB MarkRead Error]:', err.message)
    );
  }
  return all[index];
}

export function markAllNotificationsRead(userId, userRole = 'employee', channel = null) {
  const all = getAllNotifications();
  const normRole = String(userRole || '').toLowerCase();
  const normChannel = channel ? String(channel).trim().toLowerCase() : null;
  let updatedCount = 0;

  const changedItems = [];
  const updated = all.map((n) => {
    const itemChannel = getNotificationChannel(n);
    const channelMatches =
      normChannel === 'whatsapp' || normChannel === 'email'
        ? itemChannel === normChannel
        : itemChannel === 'app';

    if (!channelMatches) return n;

    const isRecipient =
      normChannel === 'whatsapp' || normChannel === 'email'
        ? isChannelRecipient(n, userId, userRole)
        : isUserRecipient(n, userId, userRole);

    if (isRecipient) {
      const readBy = Array.isArray(n.readBy) ? [...n.readBy] : [];
      if (!readBy.map(String).includes(String(userId))) {
        readBy.push(String(userId));
        updatedCount += 1;
        const nextItem = {
          ...n,
          read: true,
          readBy,
          readAt: new Date().toISOString(),
        };
        changedItems.push(nextItem);
        return nextItem;
      }
      return {
        ...n,
        read: true,
        readBy,
        readAt: n.readAt || new Date().toISOString(),
      };
    }
    return n;
  });

  if (updatedCount > 0) {
    saveAllNotifications(updated, { skipDbSync: true });
    const pool = getPool();
    if (pool) {
      Promise.all(changedItems.map((n) => upsertNotificationInDb(pool, n))).catch((err) =>
        console.error('[Notifications DB MarkAllRead Error]:', err.message)
      );
    }
  }

  return updatedCount;
}

export function findNotificationById(notificationId) {
  const all = getAllNotifications();
  return all.find((n) => String(n.id) === String(notificationId)) || null;
}

export function deleteNotification(notificationId, userId, userRole = 'employee') {
  const all = getAllNotifications();
  const index = all.findIndex((n) => String(n.id) === String(notificationId));

  if (index === -1) return { deleted: false, reason: 'not_found' };

  const target = all[index];
  const isAdmin = String(userRole || '').toLowerCase() === 'admin';
  const isOwner =
    (target.recipientId && String(target.recipientId) === String(userId)) ||
    (target.targetId && String(target.targetId) === String(userId)) ||
    (target.senderId && String(target.senderId) === String(userId));

  if (!isAdmin && !isOwner) {
    return { deleted: false, reason: 'forbidden' };
  }

  all.splice(index, 1);
  saveAllNotifications(all, { skipDbSync: true });
  const pool = getPool();
  if (pool) {
    pool.execute('DELETE FROM notifications WHERE id = ?', [String(notificationId)]).catch((err) =>
      console.error('[Notifications DB Delete Error]:', err.message)
    );
  }
  return { deleted: true };
}
