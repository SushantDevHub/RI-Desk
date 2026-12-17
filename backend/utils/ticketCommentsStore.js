import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';
import { isSafeStringId } from './inputValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const COMMENTS_FILE = path.join(DATA_DIR, 'ticket_comments.json');

const initializedPools = new WeakSet();

async function ensureCommentsTable(pool) {
  if (!pool || initializedPools.has(pool)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ticket_comments (
      id VARCHAR(64) PRIMARY KEY,
      ticketId VARCHAR(64) NOT NULL,
      authorName VARCHAR(150) NOT NULL DEFAULT 'Client',
      authorRole ENUM('client', 'admin', 'employee') NOT NULL DEFAULT 'client',
      authorId BIGINT DEFAULT NULL,
      body LONGTEXT NOT NULL,
      isInternal TINYINT(1) NOT NULL DEFAULT 0,
      source VARCHAR(64) NOT NULL DEFAULT 'support_center',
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
    source: String(row.source || 'support_center'),
    createdAt: row.createdAt,
  };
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
 * Fetches all comments for a ticket ordered chronologically.
 */
export async function getCommentsByTicketId(ticketId, { includeInternal = true } = {}) {
  if (!isSafeStringId(ticketId)) return [];
  const cleanId = ticketId.trim();

  const pool = getPool();
  let list = [];
  if (pool) {
    await ensureCommentsTable(pool);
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
  source = 'support_center',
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
  const cleanSource = String(source || 'support_center').trim().slice(0, 64);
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
    await ensureCommentsTable(pool);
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
