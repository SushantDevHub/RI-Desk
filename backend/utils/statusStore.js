import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const STATUSES_FILE = path.join(DATA_DIR, 'statuses.json');

export const VALID_ENTITY_TYPES = new Set(['ticket', 'client', 'employee']);
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const VALID_ROW_STATUSES_BY_ENTITY = {
  ticket: new Set(['active', 'inactive']),
  client: new Set(['active', 'inactive', 'suspended', 'terminated']),
  employee: new Set(['active', 'inactive']),
};

/**
 * Normalizes a Status Master row state based on entityType.
 */
export function normalizeMasterRowStatus(status, entityType = 'ticket') {
  const norm = String(status || 'active').trim().toLowerCase();
  const allowed =
    VALID_ROW_STATUSES_BY_ENTITY[entityType] || VALID_ROW_STATUSES_BY_ENTITY.ticket;
  return allowed.has(norm) ? norm : 'active';
}

export const CORE_DEFAULT_STATUS_VALUES = {
  ticket: new Set(['open', 'in-progress', 'resolved']),
  client: new Set(['active', 'inactive', 'suspended', 'terminated']),
  employee: new Set(['active', 'inactive']),
};

const DEFAULT_STATUSES_SEED = [
  {
    id: 1,
    entityType: 'ticket',
    label: 'Open',
    value: 'open',
    color: '#2563eb',
    description: 'Newly created or reopened tickets awaiting resolution.',
    isSystem: true,
    status: 'active',
    sortOrder: 1,
  },
  {
    id: 2,
    entityType: 'ticket',
    label: 'In Progress',
    value: 'in-progress',
    color: '#d97706',
    description: 'Tickets actively being investigated or worked on.',
    isSystem: true,
    status: 'active',
    sortOrder: 2,
  },
  {
    id: 3,
    entityType: 'ticket',
    label: 'Resolved',
    value: 'resolved',
    color: '#059669',
    description: 'Completed tickets marked resolved with closure notes.',
    isSystem: true,
    status: 'active',
    sortOrder: 3,
  },
  {
    id: 4,
    entityType: 'client',
    label: 'Active',
    value: 'active',
    color: '#059669',
    description: 'Active client accounts with full portal & support access.',
    isSystem: true,
    status: 'active',
    sortOrder: 1,
  },
  {
    id: 5,
    entityType: 'client',
    label: 'Inactive',
    value: 'inactive',
    color: '#64748b',
    description: 'Dormant or paused client accounts.',
    isSystem: true,
    status: 'active',
    sortOrder: 2,
  },
  {
    id: 6,
    entityType: 'client',
    label: 'Suspended',
    value: 'suspended',
    color: '#d97706',
    description: 'Temporarily suspended client accounts pending review.',
    isSystem: true,
    status: 'active',
    sortOrder: 3,
  },
  {
    id: 7,
    entityType: 'client',
    label: 'Terminated',
    value: 'terminated',
    color: '#dc2626',
    description: 'Closed or offboarded client accounts.',
    isSystem: true,
    status: 'active',
    sortOrder: 4,
  },
  {
    id: 8,
    entityType: 'employee',
    label: 'Active',
    value: 'active',
    color: '#059669',
    description: 'Active staff members who can sign in and handle tickets.',
    isSystem: true,
    status: 'active',
    sortOrder: 1,
  },
  {
    id: 9,
    entityType: 'employee',
    label: 'Inactive',
    value: 'inactive',
    color: '#64748b',
    description: 'Deactivated staff accounts blocked from signing in.',
    isSystem: true,
    status: 'active',
    sortOrder: 2,
  },
];

let seedPromise = null;

/**
 * Converts a display label or key into a URL/DB-safe status slug.
 */
export function slugifyStatusValue(input = '') {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function buildSeedRecords() {
  const now = new Date().toISOString();
  return DEFAULT_STATUSES_SEED.map((item) => ({
    ...item,
    createdBy: 'System',
    createdAt: now,
    updatedAt: now,
  }));
}

function ensureJsonSeeded() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STATUSES_FILE)) {
    fs.writeFileSync(STATUSES_FILE, JSON.stringify(buildSeedRecords(), null, 2));
  }
}

function readJsonStatuses() {
  ensureJsonSeeded();
  try {
    const raw = fs.readFileSync(STATUSES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonStatuses(items) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATUSES_FILE, JSON.stringify(items, null, 2));
  } catch {
    // Non-critical backup write
  }
}

function normalizeColor(color) {
  const clean = String(color || '').trim();
  return HEX_COLOR_REGEX.test(clean) ? clean.toLowerCase() : '#2563eb';
}

function mapStatusRow(row) {
  if (!row) return null;
  const entityType = VALID_ENTITY_TYPES.has(String(row.entityType || '').toLowerCase())
    ? String(row.entityType).toLowerCase()
    : 'ticket';
  const label = String(row.label || '').trim();
  const value = slugifyStatusValue(row.value || label);
  return {
    id: Number(row.id),
    entityType,
    label,
    value,
    color: normalizeColor(row.color),
    description: String(row.description || ''),
    isSystem: Boolean(row.isSystem),
    status: normalizeMasterRowStatus(row.status, entityType),
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
    createdBy: row.createdBy || 'System',
    createdAt: row.createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || new Date().toISOString(),
  };
}

function sortStatusesList(items = []) {
  const entityOrder = { ticket: 1, client: 2, employee: 3 };
  return items.slice().sort(
    (a, b) =>
      (entityOrder[a.entityType] || 99) - (entityOrder[b.entityType] || 99) ||
      a.sortOrder - b.sortOrder ||
      a.id - b.id
  );
}

async function ensureMySqlSeeded(pool) {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const [countRows] = await pool.query('SELECT COUNT(*) AS cnt FROM master_statuses');
    const count = Number(countRows?.[0]?.cnt || 0);
    if (count > 0) return;

    const jsonHasFile = fs.existsSync(STATUSES_FILE);
    const seedItems = jsonHasFile ? readJsonStatuses() : buildSeedRecords();
    if (!jsonHasFile) {
      writeJsonStatuses(seedItems);
    }

    for (const item of seedItems) {
      const mapped = mapStatusRow(item);
      if (!mapped || !mapped.label || !mapped.value) continue;
      await pool.execute(
        `INSERT IGNORE INTO master_statuses
          (id, entityType, label, value, color, description, isSystem, status, sortOrder, createdBy, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(mapped.id),
          mapped.entityType,
          mapped.label,
          mapped.value,
          mapped.color,
          mapped.description,
          mapped.isSystem ? 1 : 0,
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
 * Fetches all master status records across Ticket, Client, and Employee modules.
 */
export async function getAllStatuses() {
  const pool = getPool();
  if (pool) {
    await ensureMySqlSeeded(pool);
    const [rows] = await pool.query(
      "SELECT * FROM master_statuses ORDER BY FIELD(entityType, 'ticket', 'client', 'employee'), sortOrder ASC, id ASC"
    );
    const mapped = sortStatusesList(rows.map(mapStatusRow));
    writeJsonStatuses(mapped);
    return mapped;
  }

  return sortStatusesList(readJsonStatuses().map(mapStatusRow));
}

/**
 * Returns statuses filtered by entity type ('ticket' | 'client' | 'employee').
 */
export async function getStatusesByEntity(entityType, { includeInactive = false } = {}) {
  const normEntity = String(entityType || '').trim().toLowerCase();
  const all = await getAllStatuses();
  return all.filter((item) => {
    if (normEntity && item.entityType !== normEntity) return false;
    if (!includeInactive && item.status === 'inactive') return false;
    return true;
  });
}

/**
 * Checks whether a status slug is active in Status Master for the entity (or matches existingValue).
 */
export async function isValidEntityStatusValue(entityType, candidateValue, existingValue = '') {
  const norm = slugifyStatusValue(candidateValue);
  if (!norm) return false;
  if (existingValue && slugifyStatusValue(existingValue) === norm) {
    return true;
  }
  const active = await getStatusesByEntity(entityType, { includeInactive: false });
  if (active.length > 0) {
    return active.some((item) => item.value === norm);
  }
  return Boolean(CORE_DEFAULT_STATUS_VALUES[entityType]?.has(norm));
}

/**
 * Resolves the human-readable status label from Status Master for logs and UI badges.
 */
export async function getEntityStatusLabel(entityType, value = '') {
  const norm = slugifyStatusValue(value);
  if (!norm) return '';
  const allForEntity = await getStatusesByEntity(entityType, { includeInactive: true });
  const match = allForEntity.find((item) => item.value === norm);
  if (match && match.label) return match.label;
  return norm
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Finds a single status record by numeric ID.
 */
export async function findStatusById(id) {
  const numericId = Number(id);
  if (!Number.isFinite(numericId)) return null;

  const pool = getPool();
  if (pool) {
    await ensureMySqlSeeded(pool);
    const [rows] = await pool.execute(
      'SELECT * FROM master_statuses WHERE id = ? LIMIT 1',
      [numericId]
    );
    return rows.length > 0 ? mapStatusRow(rows[0]) : null;
  }

  const all = await getAllStatuses();
  return all.find((item) => Number(item.id) === numericId) || null;
}

/**
 * Checks for duplicate status label or key within the same entityType.
 */
export async function findStatusConflict(entityType, label, value, excludeId = null) {
  const normEntity = String(entityType || '').trim().toLowerCase();
  const normLabel = String(label || '').trim().toLowerCase();
  const normValue = slugifyStatusValue(value || label);
  const all = await getAllStatuses();

  return (
    all.find((item) => {
      if (excludeId !== null && Number(item.id) === Number(excludeId)) return false;
      if (item.entityType !== normEntity) return false;
      return (
        item.label.trim().toLowerCase() === normLabel ||
        (normValue && item.value === normValue)
      );
    }) || null
  );
}

/**
 * Inserts a new status master record in MySQL and JSON backup.
 */
export async function addStatus(payload) {
  const all = await getAllStatuses();
  const nextId =
    all.length > 0 ? Math.max(...all.map((s) => Number(s.id) || 0), 0) + 1 : 1;
  const entityType = VALID_ENTITY_TYPES.has(String(payload.entityType || '').toLowerCase())
    ? String(payload.entityType).toLowerCase()
    : 'ticket';
  const sameEntity = all.filter((s) => s.entityType === entityType);
  const maxOrder = sameEntity.length > 0 ? Math.max(...sameEntity.map((s) => Number(s.sortOrder) || 0)) : 0;
  const now = new Date().toISOString();

  const label = String(payload.label || '').trim();
  const value = slugifyStatusValue(payload.value || label);

  const record = {
    id: nextId,
    entityType,
    label,
    value,
    color: normalizeColor(payload.color),
    description: String(payload.description || '').trim(),
    isSystem: false,
    status: normalizeMasterRowStatus(payload.status, entityType),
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
      `INSERT INTO master_statuses
        (id, entityType, label, value, color, description, isSystem, status, sortOrder, createdBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.entityType,
        record.label,
        record.value,
        record.color,
        record.description,
        0,
        record.status,
        record.sortOrder,
        record.createdBy,
        record.createdAt,
        record.updatedAt,
      ]
    );
    await getAllStatuses();
    return record;
  }

  writeJsonStatuses(sortStatusesList([...all, record]));
  return record;
}

/**
 * Updates an existing status master entry by ID.
 */
export async function updateStatus(id, updates) {
  const existing = await findStatusById(id);
  if (!existing) return null;

  const updatedLabel =
    updates.label !== undefined ? String(updates.label).trim() : existing.label;

  const updatedEntityType =
    updates.entityType !== undefined &&
    VALID_ENTITY_TYPES.has(String(updates.entityType).toLowerCase())
      ? String(updates.entityType).toLowerCase()
      : existing.entityType;

  const updatedValue =
    updates.value !== undefined && slugifyStatusValue(updates.value)
      ? slugifyStatusValue(updates.value)
      : existing.value;

  const merged = {
    ...existing,
    entityType: updatedEntityType,
    label: updatedLabel,
    value: updatedValue,
    color: updates.color !== undefined ? normalizeColor(updates.color) : existing.color,
    description:
      updates.description !== undefined
        ? String(updates.description).trim()
        : existing.description,
    status:
      updates.status !== undefined
        ? normalizeMasterRowStatus(updates.status, updatedEntityType)
        : normalizeMasterRowStatus(existing.status, updatedEntityType),
    sortOrder:
      updates.sortOrder !== undefined && Number.isFinite(Number(updates.sortOrder))
        ? Number(updates.sortOrder)
        : existing.sortOrder,
    updatedAt: new Date().toISOString(),
  };

  const pool = getPool();
  if (pool) {
    await pool.execute(
      `UPDATE master_statuses
       SET entityType = ?, label = ?, value = ?, color = ?, description = ?, status = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`,
      [
        merged.entityType,
        merged.label,
        merged.value,
        merged.color,
        merged.description,
        merged.status,
        merged.sortOrder,
        merged.updatedAt,
        Number(existing.id),
      ]
    );
    await getAllStatuses();
    return merged;
  }

  const all = await getAllStatuses();
  const next = all.map((s) => (Number(s.id) === Number(existing.id) ? merged : s));
  writeJsonStatuses(sortStatusesList(next));
  return merged;
}

/**
 * Deletes a non-system status master record by ID.
 */
export async function deleteStatus(id) {
  const existing = await findStatusById(id);
  if (!existing) return null;

  const pool = getPool();
  if (pool) {
    await pool.execute('DELETE FROM master_statuses WHERE id = ?', [Number(existing.id)]);
    await getAllStatuses();
    return existing;
  }

  const all = await getAllStatuses();
  const next = all.filter((s) => Number(s.id) !== Number(existing.id));
  writeJsonStatuses(next);
  return existing;
}
