import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'notification_event_settings.json');
const HISTORY_FILE = path.join(DATA_DIR, 'notification_delivery_history.json');

export const COMPANY_NAME_DEFAULT = 'Rambhiya Infotech (RI-Desk)';

export const NOTIFICATION_PLACEHOLDERS = [
  { token: '{{name}}', label: 'Recipient Name' },
  { token: '{{mobileNumber}}', label: 'Mobile Number' },
  { token: '{{email}}', label: 'Email Address' },
  { token: '{{date}}', label: 'Date & Time' },
  { token: '{{companyName}}', label: 'Company Name' },
];

export const EVENT_DEFINITIONS = [
  {
    eventKey: 'login_otp',
    label: 'Login OTP',
    description: 'Sent when a user requests a one-time verification code to sign in to RI-Desk.',
    extraPlaceholders: [
      { token: '{{otp}}', label: 'Verification OTP' },
      { token: '{{expiresIn}}', label: 'Expiry Window' },
    ],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: 'Your {{companyName}} Login OTP',
    defaultEmailHtmlBody:
      'Hello {{name}}, your {{companyName}} login OTP is {{otp}}. Valid for {{expiresIn}}. ({{date}})',
    defaultWhatsappBody:
      'Hello {{name}}, your {{companyName}} login OTP is {{otp}}. Valid for {{expiresIn}}. ({{date}})',
  },
  {
    eventKey: 'new_employee_created',
    label: 'New Employee Created',
    description: 'Sent when an administrator creates a new employee account.',
    extraPlaceholders: [{ token: '{{designation}}', label: 'Designation' }],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: 'Welcome to {{companyName}} - Account Created',
    defaultEmailHtmlBody:
      'Welcome {{name}}! Your {{companyName}} employee account ({{mobileNumber}}) was created on {{date}}.',
    defaultWhatsappBody:
      'Welcome {{name}}! Your {{companyName}} employee account ({{mobileNumber}}) was created on {{date}}.',
  },
  {
    eventKey: 'new_client_created',
    label: 'New Client Created',
    description: 'Sent when a new client organization record is onboarded in RI-Desk.',
    extraPlaceholders: [],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: 'Welcome to {{companyName}} Support Desk',
    defaultEmailHtmlBody:
      'Hello {{name}}, your client profile for {{companyName}} is created on {{date}}. Mobile: {{mobileNumber}}.',
    defaultWhatsappBody:
      'Hello {{name}}, your client profile for {{companyName}} is created on {{date}}. Mobile: {{mobileNumber}}.',
  },
  {
    eventKey: 'admin_password_reset',
    label: 'New Password Created by Admin',
    description: 'Sent when an administrator sets or resets an account password.',
    extraPlaceholders: [],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: '{{companyName}} - Password Updated by Admin',
    defaultEmailHtmlBody:
      'Security Alert: Hello {{name}}, admin updated your {{companyName}} password for {{mobileNumber}} on {{date}}.',
    defaultWhatsappBody:
      'Security Alert: Hello {{name}}, admin updated your {{companyName}} password for {{mobileNumber}} on {{date}}.',
  },
  {
    eventKey: 'change_password',
    label: 'Change Password',
    description: 'Sent when a user successfully changes their account password.',
    extraPlaceholders: [],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: '{{companyName}} - Password Changed',
    defaultEmailHtmlBody:
      'Security Notice: Hello {{name}}, your {{companyName}} password was changed on {{date}}.',
    defaultWhatsappBody:
      'Security Notice: Hello {{name}}, your {{companyName}} password was changed on {{date}}.',
  },
  {
    eventKey: 'change_pin',
    label: 'Change PIN',
    description: 'Sent when a user sets or updates their security PIN.',
    extraPlaceholders: [],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: '{{companyName}} - Security PIN Updated',
    defaultEmailHtmlBody:
      'Security Notice: Hello {{name}}, your {{companyName}} security PIN was updated on {{date}}.',
    defaultWhatsappBody:
      'Security Notice: Hello {{name}}, your {{companyName}} security PIN was updated on {{date}}.',
  },
  {
    eventKey: 'ticket_raised',
    label: 'Ticket Raised & Tracking Link',
    description: 'Sent to the client via Email and Mobile/WhatsApp when a ticket is registered.',
    extraPlaceholders: [
      { token: '{{ticketId}}', label: 'Ticket ID' },
      { token: '{{subject}}', label: 'Ticket Subject' },
      { token: '{{trackingUrl}}', label: 'Tracking URL' },
      { token: '{{secretCode}}', label: '48-Char Secret Code' },
    ],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: true,
    defaultEmailSubject: 'Ticket #{{ticketId}} Registered - {{companyName}}',
    defaultEmailHtmlBody:
      'Hello {{name}}, ticket #{{ticketId}} ({{subject}}) is registered. Track & comment: {{trackingUrl}}',
    defaultWhatsappBody:
      'Hello {{name}}, ticket #{{ticketId}} ({{subject}}) is registered. Track & comment: {{trackingUrl}}',
  },
  {
    eventKey: 'ticket_tracking_link_regenerated',
    label: 'Ticket Tracking Link Updated',
    description: 'Sent to the client by email when staff generate or regenerate a ticket tracking link.',
    extraPlaceholders: [
      { token: '{{ticketId}}', label: 'Ticket ID' },
      { token: '{{subject}}', label: 'Ticket Subject' },
      { token: '{{trackingUrl}}', label: 'Tracking URL' },
    ],
    defaultEmailEnabled: true,
    defaultWhatsappEnabled: false,
    defaultEmailSubject: 'Updated Tracking Link for Ticket #{{ticketId}} - {{companyName}}',
    defaultEmailHtmlBody:
      'Hello {{name}}, an updated tracking link is ready for ticket #{{ticketId}} ({{subject}}): {{trackingUrl}}. Your previous link is no longer valid.',
    defaultWhatsappBody:
      'Updated link for ticket #{{ticketId}}: {{trackingUrl}}. The previous tracking link is no longer valid.',
  },
];

export const EVENT_MAP = new Map(EVENT_DEFINITIONS.map((def) => [def.eventKey, def]));

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function defaultEventRecord(def) {
  return {
    eventKey: def.eventKey,
    label: def.label,
    description: def.description,
    placeholders: [...NOTIFICATION_PLACEHOLDERS, ...(def.extraPlaceholders || [])],
    emailEnabled: Boolean(def.defaultEmailEnabled),
    whatsappEnabled: Boolean(def.defaultWhatsappEnabled),
    emailSubject: def.defaultEmailSubject,
    emailHtmlBody: def.defaultEmailHtmlBody,
    whatsappBody: def.defaultWhatsappBody,
    updatedAt: null,
    updatedBy: null,
  };
}

export const MAX_MESSAGE_CONTENT_LENGTH = 165;

function normalizeSimpleTemplate(rawText, fallbackText) {
  const cleaned = typeof rawText === 'string' ? rawText.trim() : '';
  if (!cleaned) return fallbackText;
  if (cleaned.includes('max-width: 580px') || cleaned.length > MAX_MESSAGE_CONTENT_LENGTH) {
    return fallbackText;
  }
  return cleaned;
}

function normalizeEventRow(def, raw = {}) {
  return {
    eventKey: def.eventKey,
    label: def.label,
    description: def.description,
    placeholders: [...NOTIFICATION_PLACEHOLDERS, ...(def.extraPlaceholders || [])],
    emailEnabled:
      raw.emailEnabled !== undefined ? Boolean(raw.emailEnabled) : Boolean(def.defaultEmailEnabled),
    whatsappEnabled:
      raw.whatsappEnabled !== undefined
        ? Boolean(raw.whatsappEnabled)
        : Boolean(def.defaultWhatsappEnabled),
    emailSubject:
      typeof raw.emailSubject === 'string' && raw.emailSubject.trim()
        ? raw.emailSubject
        : def.defaultEmailSubject,
    emailHtmlBody: normalizeSimpleTemplate(raw.emailHtmlBody, def.defaultEmailHtmlBody),
    whatsappBody: normalizeSimpleTemplate(raw.whatsappBody, def.defaultWhatsappBody),
    updatedAt: raw.updatedAt || null,
    updatedBy: raw.updatedBy || null,
  };
}

function readSettingsFile() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettingsFile(settingsMap) {
  try {
    ensureDataDir();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settingsMap, null, 2), 'utf-8');
  } catch {
    // Non-fatal backup write failure
  }
}

function readHistoryFile() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistoryFile(items) {
  try {
    ensureDataDir();
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(items.slice(0, 500), null, 2), 'utf-8');
  } catch {
    // Non-fatal backup write failure
  }
}

async function seedMissingDefaultsInDb(pool, existingMap) {
  for (const def of EVENT_DEFINITIONS) {
    if (existingMap.has(def.eventKey)) continue;
    const rec = defaultEventRecord(def);
    await pool.execute(
      `INSERT INTO notification_event_settings
        (eventKey, label, description, emailEnabled, whatsappEnabled, emailSubject, emailHtmlBody, whatsappBody, updatedAt, updatedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE eventKey = VALUES(eventKey)`,
      [
        rec.eventKey,
        rec.label,
        rec.description,
        rec.emailEnabled ? 1 : 0,
        rec.whatsappEnabled ? 1 : 0,
        rec.emailSubject,
        rec.emailHtmlBody,
        rec.whatsappBody,
        rec.updatedAt,
        rec.updatedBy,
      ]
    );
    existingMap.set(def.eventKey, rec);
  }
}

export async function getAllNotificationEventSettings() {
  const pool = getPool();
  if (pool) {
    try {
      const [rows] = await pool.query('SELECT * FROM notification_event_settings');
      const dbMap = new Map();
      for (const row of rows) {
        const def = EVENT_MAP.get(row.eventKey);
        if (def) {
          dbMap.set(row.eventKey, normalizeEventRow(def, row));
        }
      }
      await seedMissingDefaultsInDb(pool, dbMap);
      const ordered = EVENT_DEFINITIONS.map(
        (def) => dbMap.get(def.eventKey) || defaultEventRecord(def)
      );
      const backupObj = Object.fromEntries(ordered.map((item) => [item.eventKey, item]));
      writeSettingsFile(backupObj);
      return ordered;
    } catch {
      // Fallback cleanly to file backup if table is momentarily unavailable
    }
  }

  const savedMap = readSettingsFile();
  const ordered = EVENT_DEFINITIONS.map((def) => normalizeEventRow(def, savedMap[def.eventKey] || {}));
  if (Object.keys(savedMap).length < EVENT_DEFINITIONS.length) {
    writeSettingsFile(Object.fromEntries(ordered.map((item) => [item.eventKey, item])));
  }
  return ordered;
}

export async function getNotificationEventSetting(eventKey) {
  const def = EVENT_MAP.get(String(eventKey || '').trim());
  if (!def) return null;

  const all = await getAllNotificationEventSettings();
  return all.find((item) => item.eventKey === def.eventKey) || defaultEventRecord(def);
}

export async function updateNotificationEventSetting(eventKey, updates = {}, updatedBy = 'Admin') {
  const def = EVENT_MAP.get(String(eventKey || '').trim());
  if (!def) {
    throw new Error('Unknown notification event key.');
  }

  const current = await getNotificationEventSetting(def.eventKey);
  const now = new Date().toISOString();

  const next = normalizeEventRow(def, {
    ...current,
    emailEnabled:
      updates.emailEnabled !== undefined ? Boolean(updates.emailEnabled) : current.emailEnabled,
    whatsappEnabled:
      updates.whatsappEnabled !== undefined
        ? Boolean(updates.whatsappEnabled)
        : current.whatsappEnabled,
    emailSubject:
      updates.emailSubject !== undefined
        ? String(updates.emailSubject).trim().slice(0, 500)
        : current.emailSubject,
    emailHtmlBody:
      updates.emailHtmlBody !== undefined ? String(updates.emailHtmlBody) : current.emailHtmlBody,
    whatsappBody:
      updates.whatsappBody !== undefined ? String(updates.whatsappBody) : current.whatsappBody,
    updatedAt: now,
    updatedBy: String(updatedBy || 'Admin').slice(0, 255),
  });

  const pool = getPool();
  if (pool) {
    await pool.execute(
      `INSERT INTO notification_event_settings
        (eventKey, label, description, emailEnabled, whatsappEnabled, emailSubject, emailHtmlBody, whatsappBody, updatedAt, updatedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        label = VALUES(label),
        description = VALUES(description),
        emailEnabled = VALUES(emailEnabled),
        whatsappEnabled = VALUES(whatsappEnabled),
        emailSubject = VALUES(emailSubject),
        emailHtmlBody = VALUES(emailHtmlBody),
        whatsappBody = VALUES(whatsappBody),
        updatedAt = VALUES(updatedAt),
        updatedBy = VALUES(updatedBy)`,
      [
        next.eventKey,
        next.label,
        next.description,
        next.emailEnabled ? 1 : 0,
        next.whatsappEnabled ? 1 : 0,
        next.emailSubject,
        next.emailHtmlBody,
        next.whatsappBody,
        next.updatedAt,
        next.updatedBy,
      ]
    );
  }

  const savedMap = readSettingsFile();
  savedMap[next.eventKey] = next;
  writeSettingsFile(savedMap);

  return next;
}

export async function addNotificationDeliveryLog(entry = {}) {
  const now = entry.createdAt || new Date().toISOString();
  const id =
    entry.id ||
    `ndh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const record = {
    id,
    eventKey: String(entry.eventKey || '').slice(0, 64),
    eventLabel: String(entry.eventLabel || '').slice(0, 120),
    channel: entry.channel === 'whatsapp' ? 'whatsapp' : 'email',
    recipient: String(entry.recipient || '').slice(0, 255),
    recipientName: String(entry.recipientName || '').slice(0, 255),
    status: ['sent', 'failed', 'skipped'].includes(entry.status) ? entry.status : 'sent',
    isTest: Boolean(entry.isTest),
    subject: String(entry.subject || '').slice(0, 500),
    messagePreview: String(entry.messagePreview || '').slice(0, 1000),
    errorMessage: String(entry.errorMessage || '').slice(0, 500),
    triggeredBy: String(entry.triggeredBy || 'System').slice(0, 255),
    createdAt: now,
  };

  const pool = getPool();
  if (pool) {
    try {
      await pool.execute(
        `INSERT INTO notification_delivery_history
          (id, eventKey, eventLabel, channel, recipient, recipientName, status, isTest, subject, messagePreview, errorMessage, triggeredBy, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.eventKey,
          record.eventLabel,
          record.channel,
          record.recipient,
          record.recipientName,
          record.status,
          record.isTest ? 1 : 0,
          record.subject,
          record.messagePreview,
          record.errorMessage,
          record.triggeredBy,
          record.createdAt,
        ]
      );
    } catch {
      // Also write backup file below
    }
  }

  const existing = readHistoryFile();
  existing.unshift(record);
  writeHistoryFile(existing);
  return record;
}

export async function getNotificationDeliveryHistory({
  eventKey = '',
  channel = '',
  status = '',
  limit = 100,
} = {}) {
  const parsedLimit = Number.parseInt(String(limit ?? 100), 10);
  const safeLimit = Number.isInteger(parsedLimit)
    ? Math.min(250, Math.max(1, parsedLimit))
    : 100;
  const normEvent = typeof eventKey === 'string' ? eventKey.trim() : '';
  const normChannel = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  const normStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';

  const pool = getPool();
  if (pool) {
    try {
      const clauses = [];
      const params = [];
      if (normEvent) {
        clauses.push('eventKey = ?');
        params.push(normEvent);
      }
      if (normChannel === 'email' || normChannel === 'whatsapp') {
        clauses.push('channel = ?');
        params.push(normChannel);
      }
      if (['sent', 'failed', 'skipped'].includes(normStatus)) {
        clauses.push('status = ?');
        params.push(normStatus);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute(
        `SELECT * FROM notification_delivery_history ${where} ORDER BY createdAt DESC LIMIT ?`,
        [...params, safeLimit]
      );
      return rows.map((row) => ({
        id: row.id,
        eventKey: row.eventKey,
        eventLabel: row.eventLabel || EVENT_MAP.get(row.eventKey)?.label || row.eventKey,
        channel: row.channel,
        recipient: row.recipient || '',
        recipientName: row.recipientName || '',
        status: row.status,
        isTest: Boolean(row.isTest),
        subject: row.subject || '',
        messagePreview: row.messagePreview || '',
        errorMessage: row.errorMessage || '',
        triggeredBy: row.triggeredBy || 'System',
        createdAt: row.createdAt,
      }));
    } catch {
      // Fallback cleanly to file backup
    }
  }

  return readHistoryFile()
    .filter((item) => {
      if (normEvent && item.eventKey !== normEvent) return false;
      if ((normChannel === 'email' || normChannel === 'whatsapp') && item.channel !== normChannel) {
        return false;
      }
      if (['sent', 'failed', 'skipped'].includes(normStatus) && item.status !== normStatus) {
        return false;
      }
      return true;
    })
    .slice(0, safeLimit);
}
