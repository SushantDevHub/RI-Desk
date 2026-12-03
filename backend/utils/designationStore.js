import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DESIGNATIONS_FILE = path.join(DATA_DIR, 'designations.json');

const DEFAULT_DESIGNATIONS_SEED = [
  {
    id: 1,
    title: 'Support Specialist',
    code: 'SSP',
    department: 'Support',
    description: 'Frontline customer support and ticket resolution.',
    status: 'active',
    sortOrder: 1,
  },
  {
    id: 2,
    title: 'Technical Support Engineer',
    code: 'TSE',
    department: 'Technical Support',
    description: 'Diagnoses API, portal, and transaction processing issues.',
    status: 'active',
    sortOrder: 2,
  },
  {
    id: 3,
    title: 'Senior Support Executive',
    code: 'SSE',
    department: 'Support',
    description: 'Handles escalated tickets and guides junior executives.',
    status: 'active',
    sortOrder: 3,
  },
  {
    id: 4,
    title: 'Helpdesk Analyst',
    code: 'HDA',
    department: 'Helpdesk',
    description: 'Triages incoming requests and tracks SLA queues.',
    status: 'active',
    sortOrder: 4,
  },
  {
    id: 5,
    title: 'Client Relationship Executive',
    code: 'CRE',
    department: 'Client Relations',
    description: 'Manages client onboarding, KYC follow-ups, and account care.',
    status: 'active',
    sortOrder: 5,
  },
  {
    id: 6,
    title: 'Operations Executive',
    code: 'OPE',
    department: 'Operations',
    description: 'Coordinates daily operational workflows and operator checks.',
    status: 'active',
    sortOrder: 6,
  },
  {
    id: 7,
    title: 'Billing & Accounts Executive',
    code: 'BAE',
    department: 'Billing & Accounts',
    description: 'Oversees client rentals, wallet settlements, and invoices.',
    status: 'active',
    sortOrder: 7,
  },
  {
    id: 8,
    title: 'System Administrator',
    code: 'SYS',
    department: 'IT & Admin',
    description: 'Administers portal configuration, permissions, and systems.',
    status: 'active',
    sortOrder: 8,
  },
  {
    id: 9,
    title: 'Team Lead',
    code: 'TML',
    department: 'Management',
    description: 'Supervises support operations and reviews team performance.',
    status: 'active',
    sortOrder: 9,
  },
];

let seedPromise = null;

/**
 * Converts a designation title into a URL/DB-safe slug.
 */
export function slugifyDesignationTitle(title = '') {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

/**
 * Returns normalized short uppercase code, auto-derived from title initials when blank.
 */
export function deriveDesignationCode(title = '', rawCode = '') {
  const cleanCode = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 20);
  if (cleanCode) return cleanCode;

  const words = String(title || '')
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 8);
  }
  return (words[0] || '').slice(0, 3).toUpperCase();
}

function buildSeedRecords() {
  const now = new Date().toISOString();
  return DEFAULT_DESIGNATIONS_SEED.map((item) => ({
    ...item,
    slug: slugifyDesignationTitle(item.title),
    createdBy: 'System',
    createdAt: now,
    updatedAt: now,
  }));
}

function ensureJsonSeeded() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DESIGNATIONS_FILE)) {
    fs.writeFileSync(DESIGNATIONS_FILE, JSON.stringify(buildSeedRecords(), null, 2));
    return;
  }
  try {
    const raw = fs.readFileSync(DESIGNATIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      fs.writeFileSync(DESIGNATIONS_FILE, JSON.stringify(buildSeedRecords(), null, 2));
    }
  } catch {
    fs.writeFileSync(DESIGNATIONS_FILE, JSON.stringify(buildSeedRecords(), null, 2));
  }
}

function readJsonDesignations() {
  ensureJsonSeeded();
  try {
    const raw = fs.readFileSync(DESIGNATIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonDesignations(items) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DESIGNATIONS_FILE, JSON.stringify(items, null, 2));
  } catch {
    // Non-critical backup write
  }
}

function mapDesignationRow(row) {
  if (!row) return null;
  const title = String(row.title || '').trim();
  return {
    id: Number(row.id),
    title,
    slug: row.slug || slugifyDesignationTitle(title),
    code: deriveDesignationCode(title, row.code),
    department: String(row.department || 'Support').trim() || 'Support',
    description: String(row.description || ''),
    status: row.status === 'inactive' ? 'inactive' : 'active',
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
    createdBy: row.createdBy || 'System',
    createdAt: row.createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || new Date().toISOString(),
  };
}

async function ensureMySqlSeeded(pool) {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const [countRows] = await pool.query('SELECT COUNT(*) AS cnt FROM master_designations');
    const count = Number(countRows?.[0]?.cnt || 0);
    if (count > 0) return;

    const seedItems = readJsonDesignations();
    for (const item of seedItems) {
      const mapped = mapDesignationRow(item);
      if (!mapped || !mapped.title || !mapped.slug) continue;
      await pool.execute(
        `INSERT IGNORE INTO master_designations
          (id, title, slug, code, department, description, status, sortOrder, createdBy, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(mapped.id),
          mapped.title,
          mapped.slug,
          mapped.code,
          mapped.department,
          mapped.description,
          mapped.status,
          mapped.sortOrder,
          String(mapped.createdBy || 'System'),
          String(mapped.createdAt),
          String(mapped.updatedAt),
        ]
      );
    }
  })().finally(() => {
    seedPromise = null;
  });
  return seedPromise;
}

/**
 * Fetches all designation master records ordered by sortOrder and id.
 */
export async function getAllDesignations() {
  const pool = getPool();
  if (pool) {
    await ensureMySqlSeeded(pool);
    const [rows] = await pool.query(
      'SELECT * FROM master_designations ORDER BY sortOrder ASC, id ASC'
    );
    const mapped = rows.map(mapDesignationRow);
    writeJsonDesignations(mapped);
    return mapped;
  }

  return readJsonDesignations()
    .map(mapDesignationRow)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

/**
 * Finds a single designation master record by numeric ID.
 */
export async function findDesignationById(id) {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return null;

  const pool = getPool();
  if (pool) {
    await ensureMySqlSeeded(pool);
    const [rows] = await pool.execute(
      'SELECT * FROM master_designations WHERE id = ? LIMIT 1',
      [numericId]
    );
    return rows.length > 0 ? mapDesignationRow(rows[0]) : null;
  }

  const all = await getAllDesignations();
  return all.find((item) => Number(item.id) === numericId) || null;
}

/**
 * Checks for duplicate designation title or slug.
 */
export async function findDesignationConflict(title, excludeId = null) {
  const normTitle = String(title || '').trim().toLowerCase();
  const slug = slugifyDesignationTitle(title);
  const all = await getAllDesignations();
  return (
    all.find((item) => {
      if (excludeId !== null && Number(item.id) === Number(excludeId)) return false;
      return item.title.trim().toLowerCase() === normTitle || item.slug === slug;
    }) || null
  );
}

/**
 * Adds a new designation master record.
 */
export async function addDesignation(payload) {
  const all = await getAllDesignations();
  const nextId =
    all.length > 0 ? Math.max(...all.map((d) => Number(d.id) || 0), 0) + 1 : 1;
  const maxOrder = all.length > 0 ? Math.max(...all.map((d) => Number(d.sortOrder) || 0)) : 0;
  const now = new Date().toISOString();
  const title = String(payload.title || '').trim();

  const record = {
    id: nextId,
    title,
    slug: slugifyDesignationTitle(title),
    code: deriveDesignationCode(title, payload.code),
    department: String(payload.department || 'Support').trim() || 'Support',
    description: String(payload.description || '').trim(),
    status: payload.status === 'inactive' ? 'inactive' : 'active',
    sortOrder:
      payload.sortOrder !== undefined && Number.isFinite(Number(payload.sortOrder))
        ? Number(payload.sortOrder)
        : maxOrder + 1,
    createdBy: String(payload.createdBy || 'Admin'),
    createdAt: now,
    updatedAt: now,
  };

  const pool = getPool();
  if (pool) {
    await ensureMySqlSeeded(pool);
    await pool.execute(
      `INSERT INTO master_designations
        (id, title, slug, code, department, description, status, sortOrder, createdBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.title,
        record.slug,
        record.code,
        record.department,
        record.description,
        record.status,
        record.sortOrder,
        record.createdBy,
        record.createdAt,
        record.updatedAt,
      ]
    );
    await getAllDesignations();
    return record;
  }

  writeJsonDesignations([...all, record]);
  return record;
}

/**
 * Updates an existing designation master entry by ID.
 */
export async function updateDesignation(id, updates) {
  const existing = await findDesignationById(id);
  if (!existing) return null;

  const updatedTitle =
    updates.title !== undefined ? String(updates.title).trim() : existing.title;

  const merged = {
    ...existing,
    title: updatedTitle,
    slug: slugifyDesignationTitle(updatedTitle),
    code:
      updates.code !== undefined
        ? deriveDesignationCode(updatedTitle, updates.code)
        : existing.code,
    department:
      updates.department !== undefined
        ? String(updates.department || 'Support').trim() || 'Support'
        : existing.department,
    description:
      updates.description !== undefined
        ? String(updates.description).trim()
        : existing.description,
    status:
      updates.status !== undefined
        ? updates.status === 'inactive'
          ? 'inactive'
          : 'active'
        : existing.status,
    sortOrder:
      updates.sortOrder !== undefined && Number.isFinite(Number(updates.sortOrder))
        ? Number(updates.sortOrder)
        : existing.sortOrder,
    updatedAt: new Date().toISOString(),
  };

  const pool = getPool();
  if (pool) {
    await pool.execute(
      `UPDATE master_designations
       SET title = ?, slug = ?, code = ?, department = ?, description = ?, status = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`,
      [
        merged.title,
        merged.slug,
        merged.code,
        merged.department,
        merged.description,
        merged.status,
        merged.sortOrder,
        merged.updatedAt,
        Number(existing.id),
      ]
    );
    await getAllDesignations();
    return merged;
  }

  const all = await getAllDesignations();
  const next = all.map((d) => (Number(d.id) === Number(existing.id) ? merged : d));
  writeJsonDesignations(next);
  return merged;
}

/**
 * Deletes a designation master record by ID.
 */
export async function deleteDesignation(id) {
  const existing = await findDesignationById(id);
  if (!existing) return null;

  const pool = getPool();
  if (pool) {
    await pool.execute('DELETE FROM master_designations WHERE id = ?', [Number(existing.id)]);
    await getAllDesignations();
    return existing;
  }

  const all = await getAllDesignations();
  const next = all.filter((d) => Number(d.id) !== Number(existing.id));
  writeJsonDesignations(next);
  return existing;
}
