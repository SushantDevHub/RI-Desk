import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'email_settings.json');
const SETTINGS_ROW_ID = 1;

export const VALID_EMAIL_PROVIDERS = new Set(['SMTP']);
export const VALID_EMAIL_ENCRYPTIONS = new Set(['SSL', 'TLS']);

function buildDefaultSettings() {
  const now = new Date().toISOString();
  return {
    id: SETTINGS_ROW_ID,
    enabled: false,
    provider: 'SMTP',
    host: '',
    port: '',
    username: '',
    password: '',
    encryption: 'SSL',
    notificationSubject: '',
    notificationFormat: '',
    updatedBy: 'System',
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeEmailProvider(value) {
  const raw = String(value || 'SMTP').trim();
  for (const allowed of VALID_EMAIL_PROVIDERS) {
    if (allowed.toLowerCase() === raw.toLowerCase()) return allowed;
  }
  return 'SMTP';
}

export function normalizeEmailEncryption(value) {
  const upper = String(value || 'SSL').trim().toUpperCase();
  return VALID_EMAIL_ENCRYPTIONS.has(upper) ? upper : 'SSL';
}

function normalizeEmailPort(value) {
  if (value === null || value === undefined || String(value).trim() === '') return '';
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? String(num) : '';
}

function normalizeSettingsRecord(raw = {}) {
  const defaults = buildDefaultSettings();
  return {
    id: SETTINGS_ROW_ID,
    enabled: Boolean(raw.enabled),
    provider: normalizeEmailProvider(raw.provider),
    host: String(raw.host || '').trim(),
    port: normalizeEmailPort(raw.port),
    username: String(raw.username || '').trim(),
    password: String(raw.password || ''),
    encryption: normalizeEmailEncryption(raw.encryption),
    notificationSubject: String(raw.notificationSubject ?? '').trim(),
    notificationFormat: String(raw.notificationFormat ?? '').trim(),
    updatedBy: String(raw.updatedBy || 'System').trim() || 'System',
    createdAt: String(raw.createdAt || defaults.createdAt),
    updatedAt: String(raw.updatedAt || defaults.updatedAt),
  };
}

/**
 * Masks the stored SMTP password before sending Email Settings to API clients.
 */
export function toPublicEmailSettings(record = {}) {
  const norm = normalizeSettingsRecord(record);
  const { password, ...rest } = norm;
  return {
    ...rest,
    hasPassword: Boolean(password),
  };
}

function readJsonSettings() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SETTINGS_FILE)) {
    const initial = buildDefaultSettings();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
    return normalizeSettingsRecord(parsed);
  } catch {
    const fallback = buildDefaultSettings();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(fallback, null, 2));
    return fallback;
  }
}

function writeJsonSettings(settings) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(normalizeSettingsRecord(settings), null, 2));
  } catch (err) {
    console.warn('Warning: could not sync email_settings.json:', err.message);
  }
}

/**
 * Fetches Email Settings (including stored format) from MySQL (with JSON fallback).
 */
export async function getEmailSettings() {
  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      `SELECT id, enabled, provider, host, port, username, password, encryption,
              notificationSubject, notificationFormat, updatedBy, createdAt, updatedAt
       FROM email_settings WHERE id = ? LIMIT 1`,
      [SETTINGS_ROW_ID]
    );
    if (rows.length > 0) {
      const normalized = normalizeSettingsRecord(rows[0]);
      writeJsonSettings(normalized);
      return normalized;
    }

    const initial = readJsonSettings();
    await pool.execute(
      `INSERT IGNORE INTO email_settings
       (id, enabled, provider, host, port, username, password, encryption,
        notificationSubject, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        SETTINGS_ROW_ID,
        initial.enabled ? 1 : 0,
        initial.provider,
        initial.host,
        initial.port ? Number(initial.port) : null,
        initial.username,
        initial.password,
        initial.encryption,
        initial.notificationSubject,
        initial.notificationFormat,
        initial.updatedBy,
        initial.createdAt,
        initial.updatedAt,
      ]
    );
    return initial;
  }

  return readJsonSettings();
}

/**
 * Updates Email Settings and/or Email Notification Format in MySQL (and syncs JSON fallback).
 */
export async function updateEmailSettings({
  enabled,
  provider,
  host,
  port,
  username,
  password,
  encryption,
  notificationSubject,
  notificationFormat,
  updatedBy = 'Admin',
}) {
  const existing = await getEmailSettings();
  const now = new Date().toISOString();

  const resolvedPassword =
    password !== undefined && String(password) !== '' ? String(password) : existing.password;

  const next = normalizeSettingsRecord({
    ...existing,
    enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
    provider: provider !== undefined ? normalizeEmailProvider(provider) : existing.provider,
    host: host !== undefined ? String(host || '').trim() : existing.host,
    port: port !== undefined ? normalizeEmailPort(port) : existing.port,
    username: username !== undefined ? String(username || '').trim() : existing.username,
    password: resolvedPassword,
    encryption:
      encryption !== undefined ? normalizeEmailEncryption(encryption) : existing.encryption,
    notificationSubject:
      notificationSubject !== undefined
        ? String(notificationSubject ?? '').trim()
        : existing.notificationSubject,
    notificationFormat:
      notificationFormat !== undefined
        ? String(notificationFormat ?? '').trim()
        : existing.notificationFormat,
    updatedBy: String(updatedBy || existing.updatedBy || 'Admin').trim(),
    updatedAt: now,
  });

  const pool = getPool();
  if (pool) {
    await pool.execute(
      `INSERT INTO email_settings
       (id, enabled, provider, host, port, username, password, encryption,
        notificationSubject, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         provider = VALUES(provider),
         host = VALUES(host),
         port = VALUES(port),
         username = VALUES(username),
         password = VALUES(password),
         encryption = VALUES(encryption),
         notificationSubject = VALUES(notificationSubject),
         notificationFormat = VALUES(notificationFormat),
         updatedBy = VALUES(updatedBy),
         updatedAt = VALUES(updatedAt)`,
      [
        SETTINGS_ROW_ID,
        next.enabled ? 1 : 0,
        next.provider,
        next.host,
        next.port ? Number(next.port) : null,
        next.username,
        next.password,
        next.encryption,
        next.notificationSubject,
        next.notificationFormat,
        next.updatedBy,
        next.createdAt,
        next.updatedAt,
      ]
    );
  }

  writeJsonSettings(next);
  return next;
}
