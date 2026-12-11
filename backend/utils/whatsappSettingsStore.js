import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'whatsapp_settings.json');
const SETTINGS_ROW_ID = 1;

export const VALID_REQUEST_TYPES = new Set(['GET', 'POST']);
export const VALID_PROVIDER_MODES = new Set(['gateway', 'meta_cloud']);

function buildDefaultSettings() {
  const now = new Date().toISOString();
  return {
    id: SETTINGS_ROW_ID,
    enabled: false,
    providerMode: 'gateway',
    requestType: 'GET',
    apiUrl: '',
    cloudPhoneNumberId: '',
    cloudAccessToken: '',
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

export function normalizeProviderMode(value) {
  const lower = String(value || 'gateway').trim().toLowerCase();
  return VALID_PROVIDER_MODES.has(lower) ? lower : 'gateway';
}

export function isWhatsAppConfigured(settings = {}) {
  const mode = normalizeProviderMode(settings.providerMode);
  if (mode === 'meta_cloud') {
    const phoneId = String(settings.cloudPhoneNumberId || '').trim();
    const token = String(
      settings.cloudAccessToken ||
        process.env.WHATSAPP_CLOUD_TOKEN ||
        process.env.WHATSAPP_CLOUD_ACCESS_TOKEN ||
        ''
    ).trim();
    return Boolean(phoneId && token);
  }
  const hasGatewayUrl = Boolean(String(settings.apiUrl || '').trim());
  const hasEnvMeta = Boolean(
    (process.env.WHATSAPP_CLOUD_TOKEN || process.env.WHATSAPP_CLOUD_ACCESS_TOKEN) &&
      process.env.WHATSAPP_PHONE_NUMBER_ID
  );
  return hasGatewayUrl || hasEnvMeta;
}

export function toPublicWhatsAppSettings(settings = {}) {
  const normalized = normalizeSettingsRecord(settings);
  return {
    id: normalized.id,
    enabled: normalized.enabled,
    providerMode: normalized.providerMode,
    requestType: normalized.requestType,
    apiUrl: normalized.apiUrl,
    cloudPhoneNumberId: normalized.cloudPhoneNumberId,
    hasCloudToken: Boolean(normalized.cloudAccessToken),
    configured: isWhatsAppConfigured(normalized),
    notificationFormat: normalized.notificationFormat,
    updatedBy: normalized.updatedBy,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
  };
}

function normalizeSettingsRecord(raw = {}) {
  const defaults = buildDefaultSettings();
  return {
    id: SETTINGS_ROW_ID,
    enabled: Boolean(raw.enabled),
    providerMode: normalizeProviderMode(raw.providerMode),
    requestType: normalizeRequestType(raw.requestType),
    apiUrl: String(raw.apiUrl || '').trim(),
    cloudPhoneNumberId: String(raw.cloudPhoneNumberId || '').trim(),
    cloudAccessToken: String(raw.cloudAccessToken || '').trim(),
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
 * Fetches Personal WhatsApp Settings from MySQL (with JSON fallback).
 */
export async function getWhatsAppSettings() {
  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      'SELECT id, enabled, providerMode, requestType, apiUrl, cloudPhoneNumberId, cloudAccessToken, notificationFormat, updatedBy, createdAt, updatedAt FROM whatsapp_settings WHERE id = ? LIMIT 1',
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
       (id, enabled, providerMode, requestType, apiUrl, cloudPhoneNumberId, cloudAccessToken, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        SETTINGS_ROW_ID,
        initial.enabled ? 1 : 0,
        initial.providerMode,
        initial.requestType,
        initial.apiUrl,
        initial.cloudPhoneNumberId,
        initial.cloudAccessToken,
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
  providerMode,
  requestType,
  apiUrl,
  cloudPhoneNumberId,
  cloudAccessToken,
  notificationFormat,
  updatedBy = 'Admin',
}) {
  const existing = await getWhatsAppSettings();
  const now = new Date().toISOString();

  const next = normalizeSettingsRecord({
    ...existing,
    enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
    providerMode:
      providerMode !== undefined ? normalizeProviderMode(providerMode) : existing.providerMode,
    requestType: requestType !== undefined ? normalizeRequestType(requestType) : existing.requestType,
    apiUrl: apiUrl !== undefined ? String(apiUrl || '').trim() : existing.apiUrl,
    cloudPhoneNumberId:
      cloudPhoneNumberId !== undefined
        ? String(cloudPhoneNumberId || '').trim()
        : existing.cloudPhoneNumberId,
    cloudAccessToken:
      cloudAccessToken !== undefined && String(cloudAccessToken).trim() !== ''
        ? String(cloudAccessToken).trim()
        : existing.cloudAccessToken,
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
       (id, enabled, providerMode, requestType, apiUrl, cloudPhoneNumberId, cloudAccessToken, notificationFormat, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         enabled = VALUES(enabled),
         providerMode = VALUES(providerMode),
         requestType = VALUES(requestType),
         apiUrl = VALUES(apiUrl),
         cloudPhoneNumberId = VALUES(cloudPhoneNumberId),
         cloudAccessToken = VALUES(cloudAccessToken),
         notificationFormat = VALUES(notificationFormat),
         updatedBy = VALUES(updatedBy),
         updatedAt = VALUES(updatedAt)`,
      [
        SETTINGS_ROW_ID,
        next.enabled ? 1 : 0,
        next.providerMode,
        next.requestType,
        next.apiUrl,
        next.cloudPhoneNumberId,
        next.cloudAccessToken,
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
