import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';
import { isSafeStringId } from './inputValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const TOKENS_FILE = path.join(DATA_DIR, 'ticket_tracking_tokens.json');
const COMMENTS_FILE = path.join(DATA_DIR, 'ticket_comments.json');

export const TRACKING_TOKEN_LENGTH = 48;
export const TRACKING_TOKEN_REGEX = /^[A-Za-z0-9_-]{48}$/;

const initializedPools = new WeakSet();

async function ensureTrackingTables(pool) {
  if (!pool || initializedPools.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ticket_tracking_tokens (
      id VARCHAR(64) PRIMARY KEY,
      ticketId VARCHAR(64) NOT NULL,
      tokenHash CHAR(64) NOT NULL UNIQUE,
      expiresAt VARCHAR(64) NOT NULL,
      revokedAt VARCHAR(64) DEFAULT NULL,
      revokedBy VARCHAR(255) DEFAULT NULL,
      revokeReason VARCHAR(255) NOT NULL DEFAULT '',
      lastAccessedAt VARCHAR(64) DEFAULT NULL,
      createdBy VARCHAR(255) NOT NULL DEFAULT 'System',
      createdAt VARCHAR(64) NOT NULL,
      updatedAt VARCHAR(64) NOT NULL,
      INDEX idx_ttt_ticketId (ticketId),
      INDEX idx_ttt_expiresAt (expiresAt),
      INDEX idx_ttt_revokedAt (revokedAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ticket_comments (
      id VARCHAR(64) PRIMARY KEY,
      ticketId VARCHAR(64) NOT NULL,
      authorName VARCHAR(150) NOT NULL DEFAULT 'Client',
      authorRole ENUM('client', 'admin', 'employee') NOT NULL DEFAULT 'client',
      authorId BIGINT DEFAULT NULL,
      body LONGTEXT NOT NULL,
      isInternal TINYINT(1) NOT NULL DEFAULT 0,
      source VARCHAR(64) NOT NULL DEFAULT 'tracking_portal',
      createdAt VARCHAR(64) NOT NULL,
      INDEX idx_tc_ticket_created (ticketId, createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const [commentInternalCols] = await pool.query(
    "SHOW COLUMNS FROM ticket_comments LIKE 'isInternal'"
  );
  if (commentInternalCols.length === 0) {
    await pool.query(
      'ALTER TABLE ticket_comments ADD COLUMN isInternal TINYINT(1) NOT NULL DEFAULT 0 AFTER body'
    );
  }
  initializedPools.add(pool);
}

function getTrackingTtlDays() {
  const raw = Number(process.env.TICKET_TRACKING_TTL_DAYS);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 365) {
    return raw;
  }
  return 30;
}

function getTrackingTokenPepper() {
  const configured =
    String(process.env.TICKET_TOKEN_SECRET || process.env.JWT_SECRET || '').trim();
  if (configured) return configured;
  return crypto
    .createHash('sha256')
    .update(`ri_desk_tracking_fallback:${process.cwd()}`)
    .digest('hex');
}

function readJsonArray(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(filePath, items) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
  } catch {
    // Non-critical JSON backup
  }
}

export function isValidTrackingTokenFormat(token) {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  return trimmed.length === TRACKING_TOKEN_LENGTH && TRACKING_TOKEN_REGEX.test(trimmed);
}

/**
 * Generates a cryptographically random 48-character URL-safe secret code.
 */
export function generateTrackingSecretCode() {
  return crypto.randomBytes(36).toString('base64url');
}

/**
 * Computes a keyed HMAC-SHA256 hex digest of a tracking secret code.
 * Only this hash is persisted in MySQL / JSON storage.
 */
export function hashTrackingToken(rawToken) {
  return crypto
    .createHmac('sha256', getTrackingTokenPepper())
    .update(String(rawToken || '').trim())
    .digest('hex');
}

function constantTimeHexEquals(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (!/^[0-9a-f]{64}$/i.test(hexA) || !/^[0-9a-f]{64}$/i.test(hexB)) {
    return false;
  }
  const bufA = Buffer.from(hexA.toLowerCase(), 'hex');
  const bufB = Buffer.from(hexB.toLowerCase(), 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function mapTokenRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    ticketId: String(row.ticketId),
    tokenHash: String(row.tokenHash),
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt || null,
    revokedBy: row.revokedBy || null,
    revokeReason: row.revokeReason || '',
    lastAccessedAt: row.lastAccessedAt || null,
    createdBy: row.createdBy || 'System',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapCommentRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    ticketId: String(row.ticketId),
    authorName: String(row.authorName || 'Client'),
    authorRole: ['client', 'admin', 'employee'].includes(row.authorRole)
      ? row.authorRole
      : 'client',
    authorId:
      row.authorId !== null && row.authorId !== undefined ? Number(row.authorId) : null,
    body: String(row.body || ''),
    isInternal: Boolean(row.isInternal),
    source: String(row.source || 'tracking_portal'),
    createdAt: row.createdAt,
  };
}

async function syncTokensBackup(pool) {
  try {
    const [rows] = await pool.query('SELECT * FROM ticket_tracking_tokens');
    writeJsonArray(TOKENS_FILE, rows.map(mapTokenRow));
  } catch {
    // Non-critical backup sync
  }
}

async function syncCommentsBackup(pool) {
  try {
    const [rows] = await pool.query('SELECT * FROM ticket_comments ORDER BY createdAt ASC');
    writeJsonArray(COMMENTS_FILE, rows.map(mapCommentRow));
  } catch {
    // Non-critical backup sync
  }
}

/**
 * Issues a new 48-char tracking secret code for a ticket, storing only its HMAC-SHA256 hash.
 */
export async function issueTrackingToken(
  ticketId,
  { ttlDays = getTrackingTtlDays(), createdBy = 'System', revokeExisting = false } = {}
) {
  if (!isSafeStringId(ticketId)) {
    throw new Error('Invalid ticket ID for tracking token.');
  }
  const cleanTicketId = ticketId.trim();
  const safeTtlDays = Number.isFinite(Number(ttlDays)) && Number(ttlDays) > 0
    ? Math.min(Number(ttlDays), 365)
    : getTrackingTtlDays();

  if (revokeExisting) {
    await revokeTicketTrackingTokens(cleanTicketId, {
      revokedBy: createdBy,
      reason: 'Replaced with a newly generated tracking link.',
    });
  }

  const rawToken = generateTrackingSecretCode();
  const tokenHash = hashTrackingToken(rawToken);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + safeTtlDays * 24 * 60 * 60 * 1000).toISOString();

  const record = {
    id: `tok_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ticketId: cleanTicketId,
    tokenHash,
    expiresAt,
    revokedAt: null,
    revokedBy: null,
    revokeReason: '',
    lastAccessedAt: null,
    createdBy: String(createdBy || 'System').slice(0, 255),
    createdAt: now,
    updatedAt: now,
  };

  const pool = getPool();
  if (pool) {
    await ensureTrackingTables(pool);
    await pool.execute(
      `INSERT INTO ticket_tracking_tokens
        (id, ticketId, tokenHash, expiresAt, revokedAt, revokedBy, revokeReason, lastAccessedAt, createdBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.ticketId,
        record.tokenHash,
        record.expiresAt,
        null,
        null,
        '',
        null,
        record.createdBy,
        record.createdAt,
        record.updatedAt,
      ]
    );
    await syncTokensBackup(pool);
    return { secretCode: rawToken, tokenRecord: record };
  }

  const items = readJsonArray(TOKENS_FILE);
  items.push(record);
  writeJsonArray(TOKENS_FILE, items);
  return { secretCode: rawToken, tokenRecord: record };
}

/**
 * Validates format, HMAC hash (constant-time), revocation, and expiration of a tracking code.
 */
export async function validateTrackingToken(rawToken, { touchLastAccessed = true } = {}) {
  if (!isValidTrackingTokenFormat(rawToken)) {
    return {
      valid: false,
      statusCode: 400,
      code: 'INVALID_TOKEN_FORMAT',
      error: 'Invalid ticket tracking code format.',
    };
  }

  const cleanToken = rawToken.trim();
  const computedHash = hashTrackingToken(cleanToken);
  const pool = getPool();
  let matched = null;

  if (pool) {
    await ensureTrackingTables(pool);
    const [rows] = await pool.execute(
      'SELECT * FROM ticket_tracking_tokens WHERE tokenHash = ? LIMIT 1',
      [computedHash]
    );
    if (rows.length > 0) {
      matched = mapTokenRow(rows[0]);
    }
  } else {
    const items = readJsonArray(TOKENS_FILE).map(mapTokenRow).filter(Boolean);
    matched = items.find((item) => constantTimeHexEquals(item.tokenHash, computedHash)) || null;
  }

  if (!matched || !constantTimeHexEquals(matched.tokenHash, computedHash)) {
    return {
      valid: false,
      statusCode: 404,
      code: 'TOKEN_NOT_FOUND',
      error: 'Ticket tracking link is invalid or not found.',
    };
  }

  if (matched.revokedAt) {
    return {
      valid: false,
      statusCode: 403,
      code: 'TOKEN_REVOKED',
      error: 'This tracking link has been revoked and is no longer active.',
      tokenRecord: matched,
    };
  }

  const expiryMs = new Date(matched.expiresAt).getTime();
  if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
    return {
      valid: false,
      statusCode: 410,
      code: 'TOKEN_EXPIRED',
      error: 'This tracking link has expired.',
      tokenRecord: matched,
    };
  }

  if (touchLastAccessed) {
    const now = new Date().toISOString();
    if (pool) {
      await pool.execute(
        'UPDATE ticket_tracking_tokens SET lastAccessedAt = ?, updatedAt = ? WHERE id = ?',
        [now, now, matched.id]
      );
      matched.lastAccessedAt = now;
      matched.updatedAt = now;
    } else {
      const items = readJsonArray(TOKENS_FILE);
      const idx = items.findIndex((item) => item && item.id === matched.id);
      if (idx !== -1) {
        items[idx] = { ...items[idx], lastAccessedAt: now, updatedAt: now };
        writeJsonArray(TOKENS_FILE, items);
        matched = mapTokenRow(items[idx]);
      }
    }
  }

  return {
    valid: true,
    statusCode: 200,
    code: 'VALID',
    tokenRecord: matched,
  };
}

/**
 * Revokes all active tracking tokens for a given ticket.
 */
export async function revokeTicketTrackingTokens(
  ticketId,
  { revokedBy = 'Admin', reason = 'Revoked by support team.' } = {}
) {
  if (!isSafeStringId(ticketId)) return 0;
  const cleanId = ticketId.trim();
  const now = new Date().toISOString();
  const cleanBy = String(revokedBy || 'Admin').trim().slice(0, 255);
  const cleanReason = String(reason || '').trim().slice(0, 255);

  const pool = getPool();
  if (pool) {
    await ensureTrackingTables(pool);
    const [result] = await pool.execute(
      `UPDATE ticket_tracking_tokens
       SET revokedAt = ?, revokedBy = ?, revokeReason = ?, updatedAt = ?
       WHERE ticketId = ? AND revokedAt IS NULL`,
      [now, cleanBy, cleanReason, now, cleanId]
    );
    await syncTokensBackup(pool);
    return Number(result.affectedRows || 0);
  }

  const items = readJsonArray(TOKENS_FILE);
  let changed = 0;
  const next = items.map((item) => {
    if (item && String(item.ticketId) === cleanId && !item.revokedAt) {
      changed += 1;
      return {
        ...item,
        revokedAt: now,
        revokedBy: cleanBy,
        revokeReason: cleanReason,
        updatedAt: now,
      };
    }
    return item;
  });
  if (changed > 0) {
    writeJsonArray(TOKENS_FILE, next);
  }
  return changed;
}

/**
 * Returns non-secret tracking metadata for a ticket (used in Admin/Employee dashboards).
 */
export async function getTicketTrackingStatus(ticketId) {
  if (!isSafeStringId(ticketId)) return null;
  const cleanId = ticketId.trim();

  const pool = getPool();
  let list = [];
  if (pool) {
    await ensureTrackingTables(pool);
    const [rows] = await pool.execute(
      'SELECT * FROM ticket_tracking_tokens WHERE ticketId = ? ORDER BY createdAt DESC LIMIT 5',
      [cleanId]
    );
    list = rows.map(mapTokenRow);
  } else {
    list = readJsonArray(TOKENS_FILE)
      .map(mapTokenRow)
      .filter((item) => item && String(item.ticketId) === cleanId)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  const latest = list[0] || null;
  if (!latest) {
    return {
      status: 'none',
      hasActiveToken: false,
      expiresAt: null,
      revokedAt: null,
      revokedBy: null,
      revokeReason: '',
      lastAccessedAt: null,
      createdAt: null,
    };
  }

  const isRevoked = Boolean(latest.revokedAt);
  const expiryMs = new Date(latest.expiresAt).getTime();
  const isExpired = !Number.isFinite(expiryMs) || expiryMs <= Date.now();
  const status = isRevoked ? 'revoked' : isExpired ? 'expired' : 'active';

  return {
    status,
    hasActiveToken: status === 'active',
    expiresAt: latest.expiresAt,
    revokedAt: latest.revokedAt,
    revokedBy: latest.revokedBy,
    revokeReason: latest.revokeReason,
    lastAccessedAt: latest.lastAccessedAt,
    createdAt: latest.createdAt,
  };
}

/**
 * Fetches all comments for a ticket ordered chronologically.
 */
export async function getCommentsByTicketId(ticketId, { includeInternal = true } = {}) {
  if (!isSafeStringId(ticketId)) return [];
  const cleanId = ticketId.trim();

  const pool = getPool();
  let list = [];
  if (pool) {
    await ensureTrackingTables(pool);
    const [rows] = await pool.execute(
      'SELECT * FROM ticket_comments WHERE ticketId = ? ORDER BY createdAt ASC',
      [cleanId]
    );
    list = rows.map(mapCommentRow);
  } else {
    list = readJsonArray(COMMENTS_FILE)
      .map(mapCommentRow)
      .filter((c) => c && String(c.ticketId) === cleanId)
      .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
  }

  return includeInternal ? list : list.filter((c) => !c.isInternal);
}

/**
 * Adds a comment for a ticket in MySQL (with JSON fallback).
 */
export async function addTicketComment({
  ticketId,
  authorName = 'Client',
  authorRole = 'client',
  authorId = null,
  body,
  isInternal = false,
  source = 'tracking_portal',
}) {
  if (!isSafeStringId(ticketId)) {
    throw new Error('Invalid ticket ID.');
  }
  const cleanBody = typeof body === 'string' ? body.trim() : '';
  if (!cleanBody || cleanBody.length > 1000) {
    throw new Error('Comment must be between 1 and 1000 characters.');
  }
  const cleanRole = ['client', 'admin', 'employee'].includes(authorRole)
    ? authorRole
    : 'client';
  const cleanAuthor = String(authorName || 'Client').trim().slice(0, 150) || 'Client';
  const cleanSource = String(source || 'tracking_portal').trim().slice(0, 64);
  const internalFlag = cleanRole === 'client' ? false : Boolean(isInternal);
  const now = new Date().toISOString();

  const comment = {
    id: `cmt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ticketId: ticketId.trim(),
    authorName: cleanAuthor,
    authorRole: cleanRole,
    authorId: authorId !== null && authorId !== undefined ? Number(authorId) : null,
    body: cleanBody,
    isInternal: internalFlag,
    source: cleanSource,
    createdAt: now,
  };

  const pool = getPool();
  if (pool) {
    await ensureTrackingTables(pool);
    await pool.execute(
      `INSERT INTO ticket_comments
        (id, ticketId, authorName, authorRole, authorId, body, isInternal, source, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        comment.id,
        comment.ticketId,
        comment.authorName,
        comment.authorRole,
        comment.authorId,
        comment.body,
        comment.isInternal ? 1 : 0,
        comment.source,
        comment.createdAt,
      ]
    );
    await syncCommentsBackup(pool);
    return comment;
  }

  const items = readJsonArray(COMMENTS_FILE);
  items.push(comment);
  writeJsonArray(COMMENTS_FILE, items);
  return comment;
}
