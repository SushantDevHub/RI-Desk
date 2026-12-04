import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'whatsapp_settings.json');
const SETTINGS_ROW_ID = 1;

export const VALID_REQUEST_TYPES = new Set(['GET', 'POST']);

function buildDefaultSettings() {
  const now = new Date().toISOString();
  return {
    id: SETTINGS_ROW_ID,
    enabled: false,
    requestType: 'GET',
    apiUrl: '',
    notificationFormat: '',
    updatedBy: 'System',
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeRequestType(value) {
  const upper = String(value || 'GET').trim().toUpperCase();
  return VALID_REQUEST_TYPES.has(upper) ? upper : 'GET';
}

function normalizeSettingsRecord(raw = {}) {
  const defaults = buildDefaultSettings();
  return {
    id: SETTINGS_ROW_ID,
    enabled: Boolean(raw.enabled),
    requestType: normalizeRequestType(raw.requestType),
    apiUrl: String(raw.apiUrl || '').trim(),
    notificationFormat: String(raw.notificationFormat ?? '').trim(),
    updatedBy: String(raw.updatedBy || 'System').trim() || 'System',
    createdAt: String(raw.createdAt || defaults.createdAt),
    updatedAt: String(raw.updatedAt || defaults.updatedAt),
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
    console.warn('Warning: could not sync whatsapp_settings.json:', err.message);
  }
}

/**
 * Fetches Personal WhatsApp Settings (including notificationFormat) from MySQL (with JSON fallback).
 */
export async function getWhatsAppSettings() {
  const pool = getPool();
  if (pool) {
    const [rows] = await pool.query(
      'SELECT id, enabled, requestType, apiUrl, notificationFormat, updatedBy, createdAt, updatedAt FROM whatsapp_settings WHERE id = ? LIMIT 1',
      [SETTINGS_ROW_ID]
    );
    if (rows.length > 0) {
      const normalized = normalizeSettingsRecord(rows[0]);
      writeJsonSettings(normalized);
      return normalized;
    }

    const initial = readJsonSettings();
    await pool.execute(
      `INSERT IGNORE INTO whatsapp_settings
       (id, enabled, requestType, apiUrl, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        SETTINGS_ROW_ID,
        initial.enabled ? 1 : 0,
        initial.requestType,
        initial.apiUrl,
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
 * Updates Personal WhatsApp Settings and/or Notification Format in MySQL (and syncs JSON fallback).
 */
export async function updateWhatsAppSettings({
  enabled,
  requestType,
  apiUrl,
  notificationFormat,
  updatedBy = 'Admin',
}) {
  const existing = await getWhatsAppSettings();
  const now = new Date().toISOString();

  const next = normalizeSettingsRecord({
    ...existing,
    enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
    requestType: requestType !== undefined ? normalizeRequestType(requestType) : existing.requestType,
    apiUrl: apiUrl !== undefined ? String(apiUrl || '').trim() : existing.apiUrl,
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
      `INSERT INTO whatsapp_settings
       (id, enabled, requestType, apiUrl, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         requestType = VALUES(requestType),
         apiUrl = VALUES(apiUrl),
         notificationFormat = VALUES(notificationFormat),
         updatedBy = VALUES(updatedBy),
         updatedAt = VALUES(updatedAt)`,
      [
        SETTINGS_ROW_ID,
        next.enabled ? 1 : 0,
        next.requestType,
        next.apiUrl,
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
