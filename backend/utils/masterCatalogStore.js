import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const ALLOWED_TABLES = new Set(['master_services', 'master_features']);

export const DEFAULT_SERVICES_SEED = [
  { id: 1, name: 'Broadband', description: 'Fiber and wired broadband bill & connection services.', status: 'active', sortOrder: 1 },
  { id: 2, name: 'Cable TV', description: 'Digital cable TV subscription and pack renewals.', status: 'active', sortOrder: 2 },
  { id: 3, name: 'DTH', description: 'Direct-to-home satellite TV recharge services.', status: 'active', sortOrder: 3 },
  { id: 4, name: 'Electricity', description: 'State electricity utility bill payment services.', status: 'active', sortOrder: 4 },
  { id: 5, name: 'Fastag', description: 'FASTag toll wallet recharge and issuer services.', status: 'active', sortOrder: 5 },
  { id: 6, name: 'Finance', description: 'Loan EMI, NBFC, and microfinance collections.', status: 'active', sortOrder: 6 },
  { id: 7, name: 'Gift Cards', description: 'Digital brand vouchers and e-gift card distribution.', status: 'active', sortOrder: 7 },
  { id: 8, name: 'Insurance', description: 'Insurance premium payment and policy renewal services.', status: 'active', sortOrder: 8 },
  { id: 9, name: 'LPG Booking', description: 'Cooking gas cylinder booking and refill payments.', status: 'active', sortOrder: 9 },
  { id: 10, name: 'Landline', description: 'Fixed-line telecom bill payment services.', status: 'active', sortOrder: 10 },
  { id: 11, name: 'Mobile', description: 'Prepaid mobile recharge and plan activations.', status: 'active', sortOrder: 11 },
  { id: 12, name: 'Payment', description: 'Payment gateway, UPI, and payout integrations.', status: 'active', sortOrder: 12 },
  { id: 13, name: 'Pipe Gas', description: 'Piped natural gas (PNG) utility bill payments.', status: 'active', sortOrder: 13 },
  { id: 14, name: 'Postpaid', description: 'Mobile postpaid bill settlement services.', status: 'active', sortOrder: 14 },
  { id: 15, name: 'Recharge', description: 'Unified multi-operator recharge API & portal.', status: 'active', sortOrder: 15 },
  { id: 16, name: 'Technical', description: 'API integration, webhook, and custom tech support.', status: 'active', sortOrder: 16 },
  { id: 17, name: 'Wallet', description: 'Digital wallet ledger, load, and fund management.', status: 'active', sortOrder: 17 },
  { id: 18, name: 'Water', description: 'Municipal water supply bill payment services.', status: 'active', sortOrder: 18 },
];

export const DEFAULT_FEATURES_SEED = [
  { id: 1, name: 'WhatsApp', description: 'Automated WhatsApp notifications and client updates.', status: 'active', sortOrder: 1 },
  { id: 2, name: 'Email', description: 'Automated email alerts, summaries, and support mailers.', status: 'active', sortOrder: 2 },
];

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
 * Builds a MySQL + JSON fallback store for a simple Client catalog (Services or Features).
 */
export function createMasterCatalogStore({ tableName, jsonFileName, defaultSeed }) {
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`Unsupported catalog table: ${tableName}`);
  }

  const filePath = path.join(DATA_DIR, jsonFileName);
  let seedPromise = null;

  function buildSeedRecords() {
    const now = new Date().toISOString();
    return defaultSeed.map((item) => ({
      ...item,
      slug: slugifyCatalogName(item.name),
      createdBy: 'System',
      createdAt: now,
      updatedAt: now,
    }));
  }

  function ensureJsonSeeded() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(buildSeedRecords(), null, 2));
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (!Array.isArray(parsed) || parsed.length === 0) {
        fs.writeFileSync(filePath, JSON.stringify(buildSeedRecords(), null, 2));
      }
    } catch {
      fs.writeFileSync(filePath, JSON.stringify(buildSeedRecords(), null, 2));
    }
  }

  function readJsonItems() {
    ensureJsonSeeded();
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
      createdBy: row.createdBy || 'System',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
    };
  }

  async function ensureMySqlSeeded(pool) {
    if (seedPromise) return seedPromise;
    seedPromise = (async () => {
      const [countRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM \`${tableName}\``);
      const count = Number(countRows?.[0]?.cnt || 0);
      if (count > 0) return;

      const seedItems = readJsonItems();
      for (const item of seedItems) {
        const mapped = mapRow(item);
        if (!mapped || !mapped.name || !mapped.slug) continue;
        await pool.execute(
          `INSERT IGNORE INTO \`${tableName}\`
            (id, name, slug, description, status, sortOrder, createdBy, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            Number(mapped.id),
            mapped.name,
            mapped.slug,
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

  async function getAll() {
    const pool = getPool();
    if (pool) {
      await ensureMySqlSeeded(pool);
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
    if (!Number.isFinite(numericId)) return null;

    const pool = getPool();
    if (pool) {
      await ensureMySqlSeeded(pool);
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
      await ensureMySqlSeeded(pool);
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
  defaultSeed: DEFAULT_SERVICES_SEED,
});

export const featuresStore = createMasterCatalogStore({
  tableName: 'master_features',
  jsonFileName: 'features.json',
  defaultSeed: DEFAULT_FEATURES_SEED,
});
