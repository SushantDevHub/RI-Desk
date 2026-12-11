import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const CATEGORIES_FILE = path.join(DATA_DIR, 'categories.json');

export const VALID_PROVIDER_TYPES = new Set([
  '',
  'mobile',
  'dth',
  'payment',
  'electricity',
]);

export function slugifyCategoryName(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function ensureJsonFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(CATEGORIES_FILE)) {
    fs.writeFileSync(CATEGORIES_FILE, '[]');
  }
}

function readJsonCategories() {
  ensureJsonFile();
  try {
    const raw = fs.readFileSync(CATEGORIES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonCategories(items) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CATEGORIES_FILE, JSON.stringify(items, null, 2));
  } catch {
    // Non-critical backup write
  }
}

function mapCategoryRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name || '',
    slug: row.slug || slugifyCategoryName(row.name || ''),
    description: row.description || '',
    isTransaction: Boolean(row.isTransaction),
    providerType: VALID_PROVIDER_TYPES.has(row.providerType) ? row.providerType : '',
    status: row.status === 'inactive' ? 'inactive' : 'active',
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
    createdBy: row.createdBy || 'Admin',
    createdAt: row.createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || new Date().toISOString(),
  };
}

export async function getAllCategories() {
  const pool = getPool();
  if (pool) {
    const [rows] = await pool.query(
      'SELECT * FROM master_categories ORDER BY sortOrder ASC, id ASC'
    );
    const mapped = rows.map(mapCategoryRow);
    writeJsonCategories(mapped);
    return mapped;
  }

  return readJsonCategories()
    .map(mapCategoryRow)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

export async function findCategoryById(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;

  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      'SELECT * FROM master_categories WHERE id = ? LIMIT 1',
      [numericId]
    );
    return rows.length > 0 ? mapCategoryRow(rows[0]) : null;
  }

  const all = await getAllCategories();
  return all.find((item) => Number(item.id) === numericId) || null;
}

export async function findCategoryConflict(name, excludeId = null) {
  const normName = String(name || '').trim().toLowerCase();
  const slug = slugifyCategoryName(name);
  const all = await getAllCategories();
  return (
    all.find((item) => {
      if (excludeId !== null && Number(item.id) === Number(excludeId)) return false;
      return item.name.trim().toLowerCase() === normName || item.slug === slug;
    }) || null
  );
}

export async function addCategory(payload) {
  const all = await getAllCategories();
  const nextId =
    all.length > 0 ? Math.max(...all.map((c) => Number(c.id) || 0), Date.now() - 1) + 1 : Date.now();
  const maxOrder = all.length > 0 ? Math.max(...all.map((c) => Number(c.sortOrder) || 0)) : 0;
  const now = new Date().toISOString();

  const record = {
    id: nextId,
    name: String(payload.name || '').trim(),
    slug: slugifyCategoryName(payload.name),
    description: String(payload.description || '').trim(),
    isTransaction: Boolean(payload.isTransaction),
    providerType: VALID_PROVIDER_TYPES.has(payload.providerType) ? payload.providerType : '',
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
    await pool.execute(
      `INSERT INTO master_categories
        (id, name, slug, description, isTransaction, providerType, status, sortOrder, createdBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        record.slug,
        record.description,
        record.isTransaction ? 1 : 0,
        record.providerType,
        record.status,
        record.sortOrder,
        record.createdBy,
        record.createdAt,
        record.updatedAt,
      ]
    );
    await getAllCategories();
    return record;
  }

  const next = [...all, record];
  writeJsonCategories(next);
  return record;
}

export async function updateCategory(id, updates) {
  const existing = await findCategoryById(id);
  if (!existing) return null;

  const updatedName =
    updates.name !== undefined ? String(updates.name).trim() : existing.name;

  const merged = {
    ...existing,
    name: updatedName,
    slug: slugifyCategoryName(updatedName),
    description:
      updates.description !== undefined
        ? String(updates.description).trim()
        : existing.description,
    isTransaction:
      updates.isTransaction !== undefined
        ? Boolean(updates.isTransaction)
        : existing.isTransaction,
    providerType:
      updates.providerType !== undefined && VALID_PROVIDER_TYPES.has(updates.providerType)
        ? updates.providerType
        : existing.providerType,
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
      `UPDATE master_categories
       SET name = ?, slug = ?, description = ?, isTransaction = ?, providerType = ?, status = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`,
      [
        merged.name,
        merged.slug,
        merged.description,
        merged.isTransaction ? 1 : 0,
        merged.providerType,
        merged.status,
        merged.sortOrder,
        merged.updatedAt,
        Number(existing.id),
      ]
    );
    await getAllCategories();
    return merged;
  }

  const all = await getAllCategories();
  const next = all.map((c) => (Number(c.id) === Number(existing.id) ? merged : c));
  writeJsonCategories(next);
  return merged;
}

export async function deleteCategory(id) {
  const existing = await findCategoryById(id);
  if (!existing) return null;

  const pool = getPool();
  if (pool) {
    await pool.execute('DELETE FROM master_categories WHERE id = ?', [Number(existing.id)]);
    await getAllCategories();
    return existing;
  }

  const all = await getAllCategories();
  const next = all.filter((c) => Number(c.id) !== Number(existing.id));
  writeJsonCategories(next);
  return existing;
}
