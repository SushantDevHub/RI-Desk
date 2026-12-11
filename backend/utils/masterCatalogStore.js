import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const ALLOWED_TABLES = new Set(['master_services', 'master_features']);

/**
 * Converts a catalog name into a URL/DB-safe slug.
 */
export function slugifyCatalogName(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

/**
 * Builds a MySQL + JSON store for a simple Client catalog (Services or Features).
 */
export function createMasterCatalogStore({ tableName, jsonFileName }) {
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`Unsupported catalog table: ${tableName}`);
  }

  const filePath = path.join(DATA_DIR, jsonFileName);

  function ensureJsonFile() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, '[]');
    }
  }

  function readJsonItems() {
    ensureJsonFile();
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeJsonItems(items) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(filePath, JSON.stringify(items, null, 2));
    } catch {
      // Non-critical backup write
    }
  }

  function mapRow(row) {
    if (!row) return null;
    const name = String(row.name || '').trim();
    return {
      id: Number(row.id),
      name,
      slug: row.slug || slugifyCatalogName(name),
      description: String(row.description || ''),
      status: row.status === 'inactive' ? 'inactive' : 'active',
      sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
      createdBy: row.createdBy || 'Admin',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
    };
  }

  async function getAll() {
    const pool = getPool();
    if (pool) {
      const [rows] = await pool.query(
        `SELECT * FROM \`${tableName}\` ORDER BY sortOrder ASC, id ASC`
      );
      const mapped = rows.map(mapRow);
      writeJsonItems(mapped);
      return mapped;
    }
    return readJsonItems()
      .map(mapRow)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  async function findById(id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) return null;

    const pool = getPool();
    if (pool) {
      const [rows] = await pool.execute(
        `SELECT * FROM \`${tableName}\` WHERE id = ? LIMIT 1`,
        [numericId]
      );
      return rows.length > 0 ? mapRow(rows[0]) : null;
    }

    const all = await getAll();
    return all.find((item) => Number(item.id) === numericId) || null;
  }

  async function findConflict(name, excludeId = null) {
    const normName = String(name || '').trim().toLowerCase();
    const slug = slugifyCatalogName(name);
    const all = await getAll();
    return (
      all.find((item) => {
        if (excludeId !== null && Number(item.id) === Number(excludeId)) return false;
        return item.name.trim().toLowerCase() === normName || item.slug === slug;
      }) || null
    );
  }

  async function add(payload) {
    const all = await getAll();
    const nextId =
      all.length > 0 ? Math.max(...all.map((c) => Number(c.id) || 0), 0) + 1 : 1;
    const maxOrder = all.length > 0 ? Math.max(...all.map((c) => Number(c.sortOrder) || 0)) : 0;
    const now = new Date().toISOString();
    const name = String(payload.name || '').trim();

    const record = {
      id: nextId,
      name,
      slug: slugifyCatalogName(name),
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
      await pool.execute(
        `INSERT INTO \`${tableName}\`
          (id, name, slug, description, status, sortOrder, createdBy, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.name,
          record.slug,
          record.description,
          record.status,
          record.sortOrder,
          record.createdBy,
          record.createdAt,
          record.updatedAt,
        ]
      );
      await getAll();
      return record;
    }

    writeJsonItems([...all, record]);
    return record;
  }

  async function update(id, updates) {
    const existing = await findById(id);
    if (!existing) return null;

    const updatedName =
      updates.name !== undefined ? String(updates.name).trim() : existing.name;

    const merged = {
      ...existing,
      name: updatedName,
      slug: slugifyCatalogName(updatedName),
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
        `UPDATE \`${tableName}\`
         SET name = ?, slug = ?, description = ?, status = ?, sortOrder = ?, updatedAt = ?
         WHERE id = ?`,
        [
          merged.name,
          merged.slug,
          merged.description,
          merged.status,
          merged.sortOrder,
          merged.updatedAt,
          Number(existing.id),
        ]
      );
      await getAll();
      return merged;
    }

    const all = await getAll();
    const next = all.map((c) => (Number(c.id) === Number(existing.id) ? merged : c));
    writeJsonItems(next);
    return merged;
  }

  async function remove(id) {
    const existing = await findById(id);
    if (!existing) return null;

    const pool = getPool();
    if (pool) {
      await pool.execute(`DELETE FROM \`${tableName}\` WHERE id = ?`, [Number(existing.id)]);
      await getAll();
      return existing;
    }

    const all = await getAll();
    const next = all.filter((c) => Number(c.id) !== Number(existing.id));
    writeJsonItems(next);
    return existing;
  }

  return {
    getAll,
    findById,
    findConflict,
    add,
    update,
    remove,
  };
}

export const servicesStore = createMasterCatalogStore({
  tableName: 'master_services',
  jsonFileName: 'services.json',
});

export const featuresStore = createMasterCatalogStore({
  tableName: 'master_features',
  jsonFileName: 'features.json',
});
