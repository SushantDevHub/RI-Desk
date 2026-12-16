import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';
import { getAllTickets, getAllTicketsSync } from './ticketStore.js';
import { isSafeStringId } from './inputValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const CLIENTS_FILE = path.join(DATA_DIR, 'clients.json');
const DELETED_SYNC_FILE = path.join(DATA_DIR, 'deleted_client_sync_keys.json');

let cachedClients = [];
let lastWrittenClientsJson = null;
let deletedSyncTableEnsured = false;

function normalizeSyncIdentityParts({
  mobileNumber = '',
  name = '',
  companyName = '',
  tickets = [],
} = {}) {
  const keys = [];
  const mob = String(mobileNumber || '').replace(/\D/g, '');
  if (mob) keys.push(`mobile:${mob}`);
  const cleanName = String(name || '').trim().toLowerCase();
  if (cleanName) keys.push(`name:${cleanName}`);
  const cleanComp = String(companyName || '').trim().toLowerCase();
  if (cleanComp) keys.push(`comp:${cleanComp}`);
  if (Array.isArray(tickets)) {
    for (const t of tickets) {
      if (t?.id) keys.push(`ticket:${String(t.id)}`);
    }
  }
  return Array.from(new Set(keys));
}

function readDeletedSyncKeysJson() {
  try {
    ensureFile();
    if (!fs.existsSync(DELETED_SYNC_FILE)) return {};
    const raw = fs.readFileSync(DELETED_SYNC_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeDeletedSyncKeysJson(mapObj) {
  try {
    ensureFile();
    fs.writeFileSync(DELETED_SYNC_FILE, JSON.stringify(mapObj || {}, null, 2));
  } catch {
    // Non-critical backup sync
  }
}

async function ensureDeletedSyncTable(pool) {
  if (!pool || deletedSyncTableEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS deleted_client_sync_keys (
      syncKey VARCHAR(255) PRIMARY KEY,
      deletedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  deletedSyncTableEnsured = true;
}

export async function loadDeletedSyncKeysMap(pool = getPool()) {
  const localMap = readDeletedSyncKeysJson();
  if (!pool) return localMap;
  try {
    await ensureDeletedSyncTable(pool);
    const [rows] = await pool.query('SELECT syncKey, deletedAt FROM deleted_client_sync_keys');
    const dbMap = {};
    for (const row of rows) {
      if (row.syncKey) dbMap[String(row.syncKey)] = String(row.deletedAt || '');
    }
    const merged = { ...localMap, ...dbMap };
    writeDeletedSyncKeysJson(merged);
    return merged;
  } catch {
    return localMap;
  }
}

async function recordDeletedClientSyncKeys(client, pool = getPool()) {
  const keys = normalizeSyncIdentityParts(client);
  if (keys.length === 0) return;
  const now = new Date().toISOString();
  const mapObj = readDeletedSyncKeysJson();
  for (const key of keys) {
    mapObj[key] = now;
  }
  writeDeletedSyncKeysJson(mapObj);

  if (pool) {
    try {
      await ensureDeletedSyncTable(pool);
      for (const key of keys) {
        await pool.execute(
          `INSERT INTO deleted_client_sync_keys (syncKey, deletedAt)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE deletedAt = VALUES(deletedAt)`,
          [key, now]
        );
      }
    } catch {
      // Fallback already persisted to JSON
    }
  }
}

async function clearDeletedClientSyncKeys(client, pool = getPool()) {
  const keys = normalizeSyncIdentityParts(client);
  if (keys.length === 0) return;
  const mapObj = readDeletedSyncKeysJson();
  let changed = false;
  for (const key of keys) {
    if (key in mapObj) {
      delete mapObj[key];
      changed = true;
    }
  }
  if (changed) writeDeletedSyncKeysJson(mapObj);

  if (pool) {
    try {
      await ensureDeletedSyncTable(pool);
      for (const key of keys) {
        await pool.execute('DELETE FROM deleted_client_sync_keys WHERE syncKey = ?', [key]);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

function ensureFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(CLIENTS_FILE)) {
    fs.writeFileSync(CLIENTS_FILE, '[]');
    lastWrittenClientsJson = '[]';
  }
}

function syncJsonBackup(clients) {
  try {
    ensureFile();
    cachedClients = Array.isArray(clients) ? [...clients] : [];
    const serialized = JSON.stringify(clients, null, 2);
    if (serialized === lastWrittenClientsJson) {
      return;
    }
    fs.writeFileSync(CLIENTS_FILE, serialized);
    lastWrittenClientsJson = serialized;
  } catch {
    // Non-critical backup sync
  }
}

function parseJsonColumn(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function serializeJson(val, defaultVal = []) {
  if (val === null || val === undefined) return JSON.stringify(defaultVal);
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

function toIsoString(val, fallback = null) {
  if (!val) return fallback;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export const VALID_CLIENT_STATUSES = new Set([
  'active',
  'inactive',
  'suspended',
  'terminated',
]);

export function normalizeClientStatus(value) {
  const norm = String(value || 'active').trim().toLowerCase().slice(0, 60);
  return norm || 'active';
}

function mapClientRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name || '',
    companyName: row.companyName || '',
    address: row.address || '',
    website: row.website || '',
    mobileNumber: row.mobileNumber || '',
    email: row.email || '',
    whatsappNumber: row.whatsappNumber || '',
    cityState: row.cityState || '',
    monthlyRental: Number.isFinite(Number(row.monthlyRental)) ? Number(row.monthlyRental) : 0,
    registrationDate: row.registrationDate || '',
    aadhaarNumber: row.aadhaarNumber || '',
    panNumber: row.panNumber || '',
    gstNumber: row.gstNumber || '',
    services: parseJsonColumn(row.services, []),
    features: parseJsonColumn(row.features, []),
    servicesFeatures: parseJsonColumn(row.servicesFeatures, []),
    status: normalizeClientStatus(row.status),
    createdBy: row.createdBy || 'Admin User',
    ticketCount: Number.isFinite(Number(row.ticketCount)) ? Number(row.ticketCount) : 0,
    tickets: parseJsonColumn(row.tickets, []),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function buildClientDbParams(c) {
  const now = new Date().toISOString();
  return [
    String(c.id),
    String(c.name || ''),
    String(c.companyName || ''),
    c.address ?? '',
    String(c.website || ''),
    String(c.mobileNumber || ''),
    String(c.email || ''),
    String(c.whatsappNumber || ''),
    String(c.cityState || ''),
    Number.isFinite(Number(c.monthlyRental)) ? Number(c.monthlyRental) : 0,
    String(c.registrationDate || ''),
    String(c.aadhaarNumber || ''),
    String(c.panNumber || ''),
    String(c.gstNumber || ''),
    serializeJson(c.services, []),
    serializeJson(c.features, []),
    serializeJson(c.servicesFeatures, []),
    normalizeClientStatus(c.status),
    String(c.createdBy || 'Admin User'),
    Number.isFinite(Number(c.ticketCount)) ? Number(c.ticketCount) : 0,
    serializeJson(c.tickets, []),
    toIsoString(c.createdAt, now),
    toIsoString(c.updatedAt, now),
  ];
}

export function getAllClientsSync() {
  if (cachedClients.length > 0) {
    return cachedClients;
  }
  if (fs.existsSync(CLIENTS_FILE)) {
    try {
      const raw = fs.readFileSync(CLIENTS_FILE, 'utf-8');
      lastWrittenClientsJson = raw;
      const parsed = JSON.parse(raw);
      cachedClients = Array.isArray(parsed) ? parsed : [];
      return cachedClients;
    } catch {
      return [];
    }
  }
  return [];
}

function sortClientsList(clients) {
  return clients.slice().sort((a, b) => {
    const timeA = new Date(a.createdAt || 0).getTime();
    const timeB = new Date(b.createdAt || 0).getTime();
    if (!isNaN(timeA) && !isNaN(timeB) && timeB !== timeA) {
      return timeB - timeA;
    }
    return String(b.id || '').localeCompare(String(a.id || ''), undefined, {
      numeric: true,
    });
  });
}

function cleanStringArray(arr) {
  if (Array.isArray(arr)) {
    return Array.from(
      new Set(
        arr
          .map((item) => String(item || '').trim())
          .filter(Boolean)
      )
    );
  }
  if (typeof arr === 'string') {
    return Array.from(
      new Set(
        arr
          .split(/[,;|]/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

/**
 * Synchronizes client data with ticket customers, removing mock/dummy data.
 * Optionally merges onto a provided base client list and base ticket list (from MySQL).
 */
export function syncClientsWithTickets(baseClients = null, baseTickets = null, deletedSyncMap = null) {
  ensureFile();
  let existingClients = [];

  if (Array.isArray(baseClients)) {
    existingClients = [...baseClients];
  } else {
    existingClients = getAllClientsSync();
  }

  const dummyNames = [
    'amitabh sharma',
    'priya nair',
    'vikram malhotra',
    'apex technologies pvt ltd',
    'finedge solutions',
    'v-logistics global',
  ];
  existingClients = existingClients.filter((c) => {
    const name = String(c.name || '').trim().toLowerCase();
    const comp = String(c.companyName || '').trim().toLowerCase();
    return !dummyNames.includes(name) && !dummyNames.includes(comp);
  });

  let tickets = [];
  if (Array.isArray(baseTickets)) {
    tickets = baseTickets;
  } else {
    try {
      const res = getAllTicketsSync();
      tickets = Array.isArray(res) ? res : [];
    } catch {
      tickets = [];
    }
  }

  const customerMap = new Map();

  tickets.forEach((ticket) => {
    const companyName = String(ticket.companyName || '').trim();
    const customer = String(ticket.customer || ticket.client || '').trim();
    const mobile = String(ticket.customerMobile || ticket.clientMobile || '').trim();
    const email = String(ticket.email || ticket.clientEmail || ticket.customerEmail || '').trim();
    if (!customer && !mobile) return;

    const key = mobile.replace(/\D/g, '') || customer.toLowerCase();

    if (!customerMap.has(key)) {
      customerMap.set(key, {
        name: customer,
        companyName,
        mobileNumber: mobile,
        email: email,
        tickets: [],
        categories: new Set(),
        earliestCreatedAt: ticket.createdAt,
        latestUpdatedAt: ticket.updatedAt || ticket.createdAt,
      });
    }

    const group = customerMap.get(key);
    if (customer && !group.name) group.name = customer;
    if (companyName && !group.companyName) group.companyName = companyName;
    if (mobile && !group.mobileNumber) group.mobileNumber = mobile;
    if (email && !group.email) group.email = email;

    const cat = String(ticket.category || '').trim();
    if (cat) {
      const capCat = cat.charAt(0).toUpperCase() + cat.slice(1).toLowerCase();
      group.categories.add(capCat);
    }

    group.tickets.push({
      id: ticket.id,
      subject: ticket.subject || '',
      category: cat ? cat.charAt(0).toUpperCase() + cat.slice(1).toLowerCase() : 'General',
      priority: ticket.priority || 'medium',
      status: ticket.status || 'open',
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt || ticket.createdAt,
    });

    if (ticket.createdAt && (!group.earliestCreatedAt || new Date(ticket.createdAt) < new Date(group.earliestCreatedAt))) {
      group.earliestCreatedAt = ticket.createdAt;
    }
    if (ticket.updatedAt && (!group.latestUpdatedAt || new Date(ticket.updatedAt) > new Date(group.latestUpdatedAt))) {
      group.latestUpdatedAt = ticket.updatedAt;
    }
  });

  let nextCliNumber = 1001;
  const mergedClients = [...existingClients];
  const indexByMobile = new Map();
  const indexByName = new Map();
  const indexByTicketId = new Map();

  mergedClients.forEach((c, idx) => {
    const m = String(c.id || '').match(/^CLI-(\d+)$/i);
    if (m) {
      nextCliNumber = Math.max(nextCliNumber, Number(m[1]) + 1);
    }
    const cMob = String(c.mobileNumber || '').replace(/\D/g, '');
    if (cMob && !indexByMobile.has(cMob)) {
      indexByMobile.set(cMob, idx);
    }
    const cName = String(c.name || '').trim().toLowerCase();
    if (cName && !indexByName.has(cName)) {
      indexByName.set(cName, idx);
    }
    const cComp = String(c.companyName || '').trim().toLowerCase();
    if (cComp && !indexByName.has(cComp)) {
      indexByName.set(cComp, idx);
    }
    if (Array.isArray(c.tickets)) {
      for (const t of c.tickets) {
        if (t?.id && !indexByTicketId.has(String(t.id))) {
          indexByTicketId.set(String(t.id), idx);
        }
      }
    }
  });

  const findExistingIndex = (group) => {
    const normMob = (group.mobileNumber || '').replace(/\D/g, '');
    if (normMob && indexByMobile.has(normMob)) {
      return indexByMobile.get(normMob);
    }
    if (Array.isArray(group.tickets)) {
      for (const t of group.tickets) {
        if (t?.id && indexByTicketId.has(String(t.id))) {
          return indexByTicketId.get(String(t.id));
        }
      }
    }
    const normName = (group.name || '').trim().toLowerCase();
    if (normName && indexByName.has(normName)) {
      return indexByName.get(normName);
    }
    return -1;
  };

  const tombstoneMap =
    deletedSyncMap && typeof deletedSyncMap === 'object'
      ? deletedSyncMap
      : readDeletedSyncKeysJson();

  const findDeletedAt = (group) => {
    const candidateKeys = [];
    const normMob = (group.mobileNumber || '').replace(/\D/g, '');
    if (normMob) candidateKeys.push(`mobile:${normMob}`);
    const normName = (group.name || '').trim().toLowerCase();
    if (normName) {
      candidateKeys.push(`name:${normName}`);
      candidateKeys.push(`comp:${normName}`);
    }
    if (Array.isArray(group.tickets)) {
      for (const t of group.tickets) {
        if (t?.id) candidateKeys.push(`ticket:${String(t.id)}`);
      }
    }
    let latestDeletedMs = 0;
    for (const key of candidateKeys) {
      if (tombstoneMap[key]) {
        const ts = Date.parse(tombstoneMap[key]);
        if (Number.isFinite(ts) && ts > latestDeletedMs) {
          latestDeletedMs = ts;
        }
      }
    }
    return latestDeletedMs;
  };

  customerMap.forEach((group) => {
    const existingIndex = findExistingIndex(group);
    const servicesFromTickets = Array.from(group.categories);

    if (existingIndex !== -1) {
      const existing = mergedClients[existingIndex];
      const existingServices = Array.isArray(existing.services) ? existing.services : [];
      const mergedServices =
        existing.createdBy === 'Ticket Sync'
          ? Array.from(new Set([...existingServices, ...servicesFromTickets]))
          : existingServices;
      const features = (Array.isArray(existing.features)
        ? existing.features
        : []
      ).filter((f) => f !== 'SMS');

      mergedClients[existingIndex] = {
        ...existing,
        name: existing.name || group.name,
        companyName: existing.companyName || group.companyName || group.name,
        mobileNumber: existing.mobileNumber || group.mobileNumber,
        email: existing.email || group.email || '',
        whatsappNumber: existing.whatsappNumber || existing.mobileNumber || group.mobileNumber,
        services: mergedServices,
        features,
        servicesFeatures: Array.from(new Set([...mergedServices, ...features])),
        ticketCount: group.tickets.length,
        tickets: group.tickets,
        updatedAt: existing.updatedAt || group.latestUpdatedAt,
      };
    } else {
      const deletedAtMs = findDeletedAt(group);
      const latestActivityMs = Date.parse(group.latestUpdatedAt || group.earliestCreatedAt || '');
      if (deletedAtMs > 0 && (!Number.isFinite(latestActivityMs) || latestActivityMs <= deletedAtMs)) {
        return;
      }

      const features = [];
      const newClient = {
        id: `CLI-${nextCliNumber++}`,
        name: group.name || 'Client',
        companyName: group.companyName || group.name || 'Client Company',
        address: '',
        website: '',
        mobileNumber: group.mobileNumber || '',
        email: group.email || '',
        whatsappNumber: group.mobileNumber || '',
        cityState: '',
        monthlyRental: 0,
        services: servicesFromTickets,
        features,
        servicesFeatures: [...servicesFromTickets],
        status: 'active',
        createdAt: group.earliestCreatedAt || new Date().toISOString(),
        updatedAt: group.latestUpdatedAt || new Date().toISOString(),
        createdBy: 'Ticket Sync',
        ticketCount: group.tickets.length,
        tickets: group.tickets,
      };
      mergedClients.push(newClient);
    }
  });

  mergedClients.forEach((client) => {
    if (!client.ticketCount && !client.tickets) {
      const normMob = (client.mobileNumber || '').replace(/\D/g, '');
      const normName = (client.name || '').toLowerCase();
      const matchedGroup = Array.from(customerMap.values()).find((g) => {
        const gMob = (g.mobileNumber || '').replace(/\D/g, '');
        const gName = (g.name || '').toLowerCase();
        return (normMob && gMob && normMob === gMob) || (normName && gName === normName);
      });
      if (matchedGroup) {
        client.ticketCount = matchedGroup.tickets.length;
        client.tickets = matchedGroup.tickets;
      } else {
        client.ticketCount = client.ticketCount || 0;
        client.tickets = client.tickets || [];
      }
    }
  });

  mergedClients.forEach((client) => {
    if (Array.isArray(client.features)) {
      client.features = client.features.filter((f) => f !== 'SMS');
    }
    if (Array.isArray(client.servicesFeatures)) {
      client.servicesFeatures = client.servicesFeatures.filter((f) => f !== 'SMS');
    }
  });

  syncJsonBackup(mergedClients);
  return mergedClients;
}

const CLIENT_UPSERT_SQL = `
  INSERT INTO clients
    (id, name, companyName, address, website, mobileNumber, email, whatsappNumber,
     cityState, monthlyRental, registrationDate, aadhaarNumber, panNumber, gstNumber,
     services, features, servicesFeatures, status,
     createdBy, ticketCount, tickets, createdAt, updatedAt)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    companyName = VALUES(companyName),
    address = VALUES(address),
    website = VALUES(website),
    mobileNumber = VALUES(mobileNumber),
    email = VALUES(email),
    whatsappNumber = VALUES(whatsappNumber),
    cityState = VALUES(cityState),
    monthlyRental = VALUES(monthlyRental),
    registrationDate = VALUES(registrationDate),
    aadhaarNumber = VALUES(aadhaarNumber),
    panNumber = VALUES(panNumber),
    gstNumber = VALUES(gstNumber),
    services = VALUES(services),
    features = VALUES(features),
    servicesFeatures = VALUES(servicesFeatures),
    status = VALUES(status),
    ticketCount = VALUES(ticketCount),
    tickets = VALUES(tickets),
    updatedAt = VALUES(updatedAt)
`;

async function refreshClientsBackup(pool) {
  try {
    const [[rows], allTickets, deletedMap] = await Promise.all([
      pool.query('SELECT * FROM clients'),
      getAllTickets(),
      loadDeletedSyncKeysMap(pool),
    ]);
    const mapped = rows.map(mapClientRow);
    return syncClientsWithTickets(mapped, allTickets, deletedMap);
  } catch {
    return cachedClients;
  }
}

export async function getAllClients() {
  const pool = getPool();
  if (pool) {
    const [[rows], allTickets, deletedMap] = await Promise.all([
      pool.query('SELECT * FROM clients'),
      getAllTickets(),
      loadDeletedSyncKeysMap(pool),
    ]);
    const mapped = rows.map(mapClientRow);
    const synced = syncClientsWithTickets(mapped, allTickets, deletedMap);
    return sortClientsList(synced);
  }

  const [allTickets, deletedMap] = await Promise.all([
    getAllTickets(),
    loadDeletedSyncKeysMap(null),
  ]);
  const clients = syncClientsWithTickets(null, allTickets, deletedMap);
  return sortClientsList(clients);
}

export async function saveAllClients(items) {
  const pool = getPool();
  if (pool && Array.isArray(items)) {
    for (const c of items) {
      if (!c.id) continue;
      await pool.execute(CLIENT_UPSERT_SQL, buildClientDbParams(c));
    }
  }
  syncJsonBackup(items);
}

export async function findClientById(id) {
  if (!isSafeStringId(id)) return null;
  const cleanId = id.trim();

  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      'SELECT * FROM clients WHERE LOWER(id) = LOWER(?) LIMIT 1',
      [cleanId]
    );
    if (rows.length > 0) {
      return mapClientRow(rows[0]);
    }
  }

  const items = await getAllClients();
  return items.find((item) => String(item.id).toLowerCase() === cleanId.toLowerCase()) || null;
}

const CLIENT_INSERT_SQL = `
  INSERT INTO clients
    (id, name, companyName, address, website, mobileNumber, email, whatsappNumber,
     cityState, monthlyRental, registrationDate, aadhaarNumber, panNumber, gstNumber,
     services, features, servicesFeatures, status,
     createdBy, ticketCount, tickets, createdAt, updatedAt)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export async function addClient(item) {
  const pool = getPool();
  await clearDeletedClientSyncKeys(item, pool);

  if (pool) {
    let candidate = { ...item };
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await pool.execute(CLIENT_INSERT_SQL, buildClientDbParams(candidate));
        break;
      } catch (err) {
        if (err?.code !== 'ER_DUP_ENTRY' || attempt === 4) {
          throw err;
        }
        const [idRows] = await pool.query('SELECT id FROM clients');
        const nextNum =
          idRows.reduce((max, row) => {
            const m = String(row.id || '').match(/^CLI-(\d+)$/i);
            return m ? Math.max(max, Number(m[1])) : max;
          }, 1000) + 1;
        candidate = { ...candidate, id: `CLI-${nextNum}` };
      }
    }
    const created = await findClientById(candidate.id);
    await refreshClientsBackup(pool);
    return created || candidate;
  }

  const items = await getAllClients();
  items.unshift(item);
  syncJsonBackup(items);
  return item;
}

const CLIENT_UPDATABLE_COLUMNS = new Set([
  'name',
  'companyName',
  'address',
  'website',
  'mobileNumber',
  'email',
  'whatsappNumber',
  'cityState',
  'monthlyRental',
  'registrationDate',
  'aadhaarNumber',
  'panNumber',
  'gstNumber',
  'services',
  'features',
  'servicesFeatures',
  'status',
  'createdBy',
  'ticketCount',
  'tickets',
  'updatedAt',
]);

export async function updateClient(id, updates) {
  if (!isSafeStringId(id)) return null;
  const cleanId = id.trim();

  const stampedUpdates = {
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  const pool = getPool();
  if (pool) {
    const entries = Object.entries(stampedUpdates).filter(
      ([key]) => CLIENT_UPDATABLE_COLUMNS.has(key) && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)
    );
    if (entries.length === 0) {
      return await findClientById(cleanId);
    }

    const setClauses = entries.map(([key]) => `\`${key}\` = ?`).join(', ');
    const values = entries.map(([key, val]) => {
      if (key === 'services' || key === 'features' || key === 'servicesFeatures' || key === 'tickets') {
        return serializeJson(val, []);
      }
      if (key === 'monthlyRental') {
        return Number.isFinite(Number(val)) ? Number(val) : 0;
      }
      if (key === 'ticketCount') {
        return Number.isFinite(Number(val)) ? Number(val) : 0;
      }
      if (key === 'status') {
        return normalizeClientStatus(val);
      }
      return val === undefined ? null : val;
    });
    values.push(cleanId);

    const [result] = await pool.execute(
      `UPDATE clients SET ${setClauses} WHERE LOWER(id) = LOWER(?)`,
      values
    );

    if (result.affectedRows === 0) {
      // Ticket-synced clients may exist in JSON/tickets before being persisted to MySQL
      const existing = await findClientById(cleanId);
      if (!existing) {
        return null;
      }
      const mergedClient = {
        ...existing,
        ...stampedUpdates,
        id: existing.id,
        createdBy:
          existing.createdBy === 'Ticket Sync' ? 'Admin User' : existing.createdBy || 'Admin User',
        status: normalizeClientStatus(
          stampedUpdates.status !== undefined ? stampedUpdates.status : existing.status
        ),
        updatedAt: stampedUpdates.updatedAt,
      };
      await pool.execute(CLIENT_UPSERT_SQL, buildClientDbParams(mergedClient));
    }

    const updated = await findClientById(cleanId);
    await refreshClientsBackup(pool);
    return updated;
  }

  const items = await getAllClients();
  const index = items.findIndex(
    (item) => String(item.id).toLowerCase() === cleanId.toLowerCase()
  );
  if (index === -1) return null;

  const currentItem = items[index];
  items[index] = {
    ...currentItem,
    ...stampedUpdates,
    createdBy:
      currentItem.createdBy === 'Ticket Sync' && stampedUpdates.createdBy === undefined
        ? 'Admin User'
        : stampedUpdates.createdBy ?? currentItem.createdBy,
  };
  syncJsonBackup(items);
  return items[index];
}

export async function deleteClient(id) {
  if (!isSafeStringId(id)) return null;
  const cleanId = id.trim();

  const pool = getPool();
  if (pool) {
    const existing = await findClientById(cleanId);
    if (existing) {
      await recordDeletedClientSyncKeys(existing, pool);
      await pool.execute('DELETE FROM clients WHERE LOWER(id) = LOWER(?)', [cleanId]);
      await refreshClientsBackup(pool);
      return existing;
    }
    return null;
  }

  const items = await getAllClients();
  const index = items.findIndex(
    (item) => String(item.id).toLowerCase() === cleanId.toLowerCase()
  );
  if (index === -1) return null;

  const [removed] = items.splice(index, 1);
  await recordDeletedClientSyncKeys(removed, null);
  syncJsonBackup(items);
  return removed;
}

/**
 * Bulk imports or updates multiple clients cleanly in one transaction.
 * Persists to MySQL via parameterized queries when connected and updates JSON backup.
 */
export async function bulkUpsertClients(
  rawRows = [],
  { duplicateMode = 'skip', createdBy = 'Bulk Import' } = {}
) {
  const existingClients = await getAllClients();
  const byMobile = new Map();
  let nextNumber = 1001;

  existingClients.forEach((client) => {
    const match = String(client.id || '').match(/^CLI-(\d+)$/i);
    if (match) {
      nextNumber = Math.max(nextNumber, Number(match[1]) + 1);
    }
    const normMob = String(client.mobileNumber || '').replace(/\D/g, '');
    if (normMob) {
      byMobile.set(normMob, client);
    }
  });

  const toInsert = [];
  const toUpdate = [];
  const errors = [];
  let skippedCount = 0;
  const now = new Date().toISOString();

  rawRows.forEach((raw, idx) => {
    const rowNumber = raw._rowNumber || idx + 2;
    const trimmedName = String(raw.name || '').trim();
    const trimmedCompany = String(raw.companyName || '').trim();
    const rawMobile = String(raw.mobileNumber || '').trim();
    const digitsMobile = rawMobile.replace(/\D/g, '');

    if (!trimmedName) {
      errors.push({ row: rowNumber, reason: 'Contact person name is required.' });
      return;
    }
    if (!trimmedCompany) {
      errors.push({ row: rowNumber, reason: 'Company name is required.' });
      return;
    }
    if (!digitsMobile || digitsMobile.length < 7) {
      errors.push({ row: rowNumber, reason: 'Valid mobile number is required.' });
      return;
    }

    const cleanedServices = cleanStringArray(raw.services);
    const cleanedFeatures = cleanStringArray(raw.features).filter((f) => f !== 'SMS');
    const mergedServicesFeatures = Array.from(
      new Set([
        ...cleanedServices,
        ...cleanedFeatures,
        ...cleanStringArray(raw.servicesFeatures).filter((f) => f !== 'SMS'),
      ])
    );

    const parsedRental = Number(String(raw.monthlyRental ?? 0).replace(/[^0-9.-]/g, ''));
    const monthlyRental = Number.isFinite(parsedRental) && parsedRental >= 0 ? parsedRental : 0;
    const status = normalizeClientStatus(raw.status);
    const rawWa = String(raw.whatsappNumber || '').trim();
    if (rawWa && !/^\d{10}$/.test(rawWa)) {
      errors.push({ row: rowNumber, reason: 'WhatsApp number must contain exactly 10 digits.' });
      return;
    }
    const whatsapp = rawWa || (/^\d{10}$/.test(digitsMobile) ? digitsMobile : '');

    const existing = byMobile.get(digitsMobile);
    if (existing) {
      if (duplicateMode === 'update') {
        const updatedRecord = {
          ...existing,
          name: trimmedName,
          companyName: trimmedCompany,
          address: raw.address !== undefined ? String(raw.address).trim() : existing.address || '',
          website: raw.website !== undefined ? String(raw.website).trim() : existing.website || '',
          mobileNumber: digitsMobile,
          email: raw.email !== undefined ? String(raw.email).trim() : existing.email || '',
          whatsappNumber: whatsapp,
          cityState: raw.cityState !== undefined ? String(raw.cityState).trim() : existing.cityState || '',
          monthlyRental: raw.monthlyRental !== undefined && raw.monthlyRental !== '' ? monthlyRental : existing.monthlyRental || 0,
          registrationDate:
            raw.registrationDate !== undefined
              ? String(raw.registrationDate).trim()
              : existing.registrationDate || '',
          aadhaarNumber:
            raw.aadhaarNumber !== undefined
              ? String(raw.aadhaarNumber).replace(/\D/g, '')
              : existing.aadhaarNumber || '',
          panNumber:
            raw.panNumber !== undefined
              ? String(raw.panNumber).trim().toUpperCase()
              : existing.panNumber || '',
          gstNumber:
            raw.gstNumber !== undefined
              ? String(raw.gstNumber).trim().toUpperCase()
              : existing.gstNumber || '',
          services: cleanedServices.length > 0 ? cleanedServices : existing.services || [],
          features: cleanedFeatures.length > 0 ? cleanedFeatures : existing.features || [],
          servicesFeatures:
            mergedServicesFeatures.length > 0
              ? mergedServicesFeatures
              : existing.servicesFeatures || [],
          status,
          updatedAt: now,
        };
        toUpdate.push(updatedRecord);
        byMobile.set(digitsMobile, updatedRecord);
      } else {
        skippedCount++;
      }
      return;
    }

    const newClient = {
      id: `CLI-${nextNumber++}`,
      name: trimmedName,
      companyName: trimmedCompany,
      address: String(raw.address || '').trim(),
      website: String(raw.website || '').trim(),
      mobileNumber: digitsMobile,
      email: String(raw.email || '').trim(),
      whatsappNumber: whatsapp,
      cityState: String(raw.cityState || '').trim(),
      monthlyRental,
      registrationDate: String(raw.registrationDate || '').trim(),
      aadhaarNumber: String(raw.aadhaarNumber || '').replace(/\D/g, ''),
      panNumber: String(raw.panNumber || '').trim().toUpperCase(),
      gstNumber: String(raw.gstNumber || '').trim().toUpperCase(),
      services: cleanedServices,
      features: cleanedFeatures,
      servicesFeatures: mergedServicesFeatures,
      status,
      createdAt: now,
      updatedAt: now,
      createdBy,
      ticketCount: 0,
      tickets: [],
    };

    toInsert.push(newClient);
    byMobile.set(digitsMobile, newClient);
  });

  const pool = getPool();
  for (const doc of [...toInsert, ...toUpdate]) {
    await clearDeletedClientSyncKeys(doc, pool);
  }
  if (pool) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const doc of [...toInsert, ...toUpdate]) {
        await conn.execute(CLIENT_UPSERT_SQL, buildClientDbParams(doc));
      }
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }
    await refreshClientsBackup(pool);
  } else {
    const updateMap = new Map(toUpdate.map((u) => [u.id, u]));
    const updatedList = existingClients.map((c) => updateMap.get(c.id) || c);
    const finalClients = [...toInsert.reverse(), ...updatedList];
    syncJsonBackup(finalClients);
  }

  return {
    importedCount: toInsert.length,
    updatedCount: toUpdate.length,
    skippedCount,
    errorCount: errors.length,
    errors,
    importedClients: toInsert,
    updatedClients: toUpdate,
  };
}
