import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../config/db.js';
import { getAllTickets, getAllTicketsSync } from './ticketStore.js';
import { isSafeStringId } from './inputValidation.js';
import {
  normalizeClientCode,
  normalizeStateValue,
  redactClientForViewer,
  stripForbiddenCredentialKeys,
  validateCreateOrImportClientRow,
} from '../modules/clients/clientService.js';
import {
  CLIENT_CODE_LOCK_NAME,
  allocateNextClientCode,
  buildUsedClientCodeSet,
  extractMaxClientCodeNumber,
  generateNextClientCode,
} from '../modules/clients/clientCodeService.js';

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
  const { state, cityState } = normalizeStateValue(row.state, row.cityState);
  return {
    id: String(row.id),
    clientCode: normalizeClientCode(row.clientCode),
    name: row.name || '',
    companyName: row.companyName || '',
    address: row.address || '',
    website: row.website || '',
    mobileNumber: row.mobileNumber || '',
    email: row.email || '',
    whatsappNumber: row.whatsappNumber || '',
    state,
    cityState,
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
  const { state, cityState } = normalizeStateValue(c.state, c.cityState);
  return [
    String(c.id),
    normalizeClientCode(c.clientCode),
    String(c.name || ''),
    String(c.companyName || ''),
    c.address ?? '',
    String(c.website || ''),
    String(c.mobileNumber || ''),
    String(c.email || ''),
    String(c.whatsappNumber || ''),
    state,
    cityState,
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
  let ticketsLoadedOk = false;
  if (Array.isArray(baseTickets)) {
    tickets = baseTickets;
    ticketsLoadedOk = true;
  } else {
    try {
      const res = getAllTicketsSync();
      if (Array.isArray(res)) {
        tickets = res;
        ticketsLoadedOk = true;
      }
    } catch {
      tickets = [];
      ticketsLoadedOk = false;
    }
  }

  const customerMap = new Map();

  tickets.forEach((ticket) => {
    const clientId = String(ticket.clientId || '').trim();
    const clientCode = normalizeClientCode(ticket.clientCode);
    const companyName = String(ticket.companyName || '').trim();
    const customer = String(ticket.customer || ticket.client || '').trim();
    const mobile = String(ticket.customerMobile || ticket.clientMobile || '').trim();
    const email = String(ticket.email || ticket.clientEmail || ticket.customerEmail || '').trim();
    if (!clientId && !clientCode && !customer && !mobile) return;

    const key = clientId
      ? `id:${clientId.toLowerCase()}`
      : clientCode
      ? `code:${clientCode.toLowerCase()}`
      : mobile.replace(/\D/g, '') || customer.toLowerCase();

    if (!customerMap.has(key)) {
      customerMap.set(key, {
        clientId,
        clientCode,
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
    if (clientId && !group.clientId) group.clientId = clientId;
    if (clientCode && !group.clientCode) group.clientCode = clientCode;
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
  const mergedClients = existingClients.map((c) => ({ ...c }));
  const indexById = new Map();
  const indexByCode = new Map();
  const indexByMobile = new Map();
  const indexByName = new Map();
  const indexByTicketId = new Map();

  const usedCodes = buildUsedClientCodeSet(mergedClients);
  const seqState = { nextNum: extractMaxClientCodeNumber(mergedClients) + 1 };

  mergedClients.forEach((c, idx) => {
    const cId = String(c.id || '').trim().toLowerCase();
    if (cId && !indexById.has(cId)) {
      indexById.set(cId, idx);
    }
    const m = String(c.id || '').match(/^CLI-(\d+)$/i);
    if (m) {
      nextCliNumber = Math.max(nextCliNumber, Number(m[1]) + 1);
    }
    const existingCode = normalizeClientCode(c.clientCode);
    if (existingCode) {
      usedCodes.add(existingCode.toLowerCase());
      if (!indexByCode.has(existingCode.toLowerCase())) {
        indexByCode.set(existingCode.toLowerCase(), idx);
      }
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
    const normId = String(group.clientId || '').trim().toLowerCase();
    if (normId && indexById.has(normId)) {
      return indexById.get(normId);
    }
    const normCode = normalizeClientCode(group.clientCode).toLowerCase();
    if (normCode && indexByCode.has(normCode)) {
      return indexByCode.get(normCode);
    }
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

  const liveTicketsByClientIdx = new Map();

  const appendLiveTickets = (idx, list) => {
    if (!liveTicketsByClientIdx.has(idx)) {
      liveTicketsByClientIdx.set(idx, new Map());
    }
    const bucket = liveTicketsByClientIdx.get(idx);
    for (const item of list) {
      if (item && item.id) {
        bucket.set(String(item.id), item);
      }
    }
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
      const features = Array.isArray(existing.features) ? [...existing.features] : [];
      const { state, cityState } = normalizeStateValue(existing.state, existing.cityState);

      appendLiveTickets(existingIndex, group.tickets);

      mergedClients[existingIndex] = {
        ...existing,
        clientCode: normalizeClientCode(existing.clientCode),
        name: existing.name || group.name,
        companyName: existing.companyName || group.companyName || group.name,
        mobileNumber: existing.mobileNumber || group.mobileNumber,
        email: existing.email || group.email || '',
        whatsappNumber: existing.whatsappNumber || '',
        state,
        cityState,
        services: mergedServices,
        features,
        servicesFeatures: Array.from(new Set([...mergedServices, ...features])),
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
        clientCode: allocateNextClientCode(usedCodes, seqState),
        name: group.name || 'Client',
        companyName: group.companyName || group.name || 'Client Company',
        address: '',
        website: '',
        mobileNumber: group.mobileNumber || '',
        email: group.email || '',
        whatsappNumber: '',
        state: '',
        cityState: '',
        monthlyRental: 0,
        registrationDate: '',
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
      const newIdx = mergedClients.push(newClient) - 1;
      appendLiveTickets(newIdx, group.tickets);
    }
  });

  if (ticketsLoadedOk) {
    mergedClients.forEach((client, idx) => {
      const bucket = liveTicketsByClientIdx.get(idx);
      const liveTickets = bucket
        ? Array.from(bucket.values()).sort((a, b) => {
            const ta = new Date(a.createdAt || 0).getTime();
            const tb = new Date(b.createdAt || 0).getTime();
            return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
          })
        : [];
      client.tickets = liveTickets;
      client.ticketCount = liveTickets.length;
    });
  } else {
    mergedClients.forEach((client) => {
      client.tickets = Array.isArray(client.tickets) ? client.tickets : [];
      client.ticketCount = Number.isFinite(Number(client.ticketCount))
        ? Number(client.ticketCount)
        : client.tickets.length;
    });
  }

  mergedClients.forEach((client) => {
    const { state, cityState } = normalizeStateValue(client.state, client.cityState);
    let code = normalizeClientCode(client.clientCode);
    if (!code) {
      code = allocateNextClientCode(usedCodes, seqState);
    }
    client.clientCode = code;
    client.state = state;
    client.cityState = cityState;
  });

  syncJsonBackup(mergedClients);
  return mergedClients;
}

const CLIENT_UPSERT_SQL = `
  INSERT INTO clients
    (id, clientCode, name, companyName, address, website, mobileNumber, email, whatsappNumber,
     state, cityState, monthlyRental, registrationDate, aadhaarNumber, panNumber, gstNumber,
     services, features, servicesFeatures, status,
     createdBy, ticketCount, tickets, createdAt, updatedAt)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON DUPLICATE KEY UPDATE
    clientCode = VALUES(clientCode),
    name = VALUES(name),
    companyName = VALUES(companyName),
    address = VALUES(address),
    website = VALUES(website),
    mobileNumber = VALUES(mobileNumber),
    email = VALUES(email),
    whatsappNumber = VALUES(whatsappNumber),
    state = VALUES(state),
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

async function persistTicketLinkChanges(pool, originalClients, syncedClients) {
  const originalById = new Map(originalClients.map((c) => [String(c.id), c]));
  for (const c of syncedClients) {
    if (!c?.id) continue;
    const orig = originalById.get(String(c.id));
    if (!orig) {
      await pool.execute(CLIENT_UPSERT_SQL, buildClientDbParams(c));
      continue;
    }
    const origTicketsJson = serializeJson(orig.tickets, []);
    const nextTicketsJson = serializeJson(c.tickets, []);
    if (
      Number(orig.ticketCount || 0) !== Number(c.ticketCount || 0) ||
      origTicketsJson !== nextTicketsJson
    ) {
      await pool.execute(
        'UPDATE clients SET ticketCount = ?, tickets = ? WHERE id = ?',
        [Number(c.ticketCount || 0), nextTicketsJson, String(c.id)]
      );
    }
  }
}

export async function syncClientsWithTicketsInDb() {
  return getAllClients();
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
    try {
      await persistTicketLinkChanges(pool, mapped, synced);
    } catch {
      // Non-fatal ticket-link cache persistence error
    }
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

export async function findClientByCode(code) {
  const cleanCode = normalizeClientCode(code);
  if (!cleanCode) return null;

  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      'SELECT * FROM clients WHERE LOWER(TRIM(clientCode)) = LOWER(?) LIMIT 1',
      [cleanCode]
    );
    if (rows.length > 0) {
      return mapClientRow(rows[0]);
    }
  }

  const items = await getAllClients();
  return (
    items.find(
      (item) => normalizeClientCode(item.clientCode).toLowerCase() === cleanCode.toLowerCase()
    ) || null
  );
}

export async function findClientById(idOrCode) {
  if (!isSafeStringId(idOrCode) && !normalizeClientCode(idOrCode)) return null;
  const cleanKey = String(idOrCode || '').trim();
  if (!cleanKey) return null;

  const pool = getPool();
  if (pool) {
    const [rows] = await pool.execute(
      `SELECT * FROM clients
       WHERE LOWER(id) = LOWER(?) OR LOWER(TRIM(clientCode)) = LOWER(?)
       ORDER BY CASE WHEN LOWER(id) = LOWER(?) THEN 0 ELSE 1 END
       LIMIT 1`,
      [cleanKey, cleanKey, cleanKey]
    );
    if (rows.length > 0) {
      return mapClientRow(rows[0]);
    }
  }

  const items = await getAllClients();
  return (
    items.find((item) => String(item.id).toLowerCase() === cleanKey.toLowerCase()) ||
    items.find(
      (item) => normalizeClientCode(item.clientCode).toLowerCase() === cleanKey.toLowerCase()
    ) ||
    null
  );
}

const CLIENT_INSERT_SQL = `
  INSERT INTO clients
    (id, clientCode, name, companyName, address, website, mobileNumber, email, whatsappNumber,
     state, cityState, monthlyRental, registrationDate, aadhaarNumber, panNumber, gstNumber,
     services, features, servicesFeatures, status,
     createdBy, ticketCount, tickets, createdAt, updatedAt)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export async function addClient(item, { autoGenerateCode = false } = {}) {
  const pool = getPool();
  await clearDeletedClientSyncKeys(item, pool);

  const explicitCode = normalizeClientCode(item?.clientCode);
  const shouldAutoGenerateCode = Boolean(autoGenerateCode || !explicitCode);

  if (pool) {
    const conn = await pool.getConnection();
    let candidate = {
      ...item,
      clientCode: explicitCode,
    };

    try {
      await conn.query('SELECT GET_LOCK(?, 10)', [CLIENT_CODE_LOCK_NAME]);

      for (let attempt = 0; attempt < 10; attempt++) {
        const [existingRows] = await conn.query('SELECT id, clientCode FROM clients');
        if (!candidate.id || attempt > 0) {
          const nextNum =
            existingRows.reduce((max, row) => {
              const m = String(row.id || '').match(/^CLI-(\d+)$/i);
              return m ? Math.max(max, Number(m[1])) : max;
            }, 1000) + 1;
          candidate.id = candidate.id && attempt === 0 ? candidate.id : `CLI-${nextNum}`;
        }

        if (shouldAutoGenerateCode) {
          candidate.clientCode = generateNextClientCode(existingRows);
        }

        try {
          await conn.execute(CLIENT_INSERT_SQL, buildClientDbParams(candidate));
          break;
        } catch (err) {
          if (err?.code !== 'ER_DUP_ENTRY') {
            throw err;
          }
          const dupMsg = String(err.message || '').toLowerCase();
          const isCodeDup = dupMsg.includes('unique_client_code') || dupMsg.includes('clientcode');
          if (isCodeDup && !shouldAutoGenerateCode) {
            const conflictErr = new Error(
              `Client Code "${candidate.clientCode}" is already assigned to another client.`
            );
            conflictErr.statusCode = 409;
            conflictErr.code = 'DUPLICATE_CLIENT_CODE';
            throw conflictErr;
          }
          if (attempt === 9) {
            throw err;
          }
          if (!isCodeDup || dupMsg.includes('primary')) {
            candidate.id = '';
          }
        }
      }
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?)', [CLIENT_CODE_LOCK_NAME]).catch(() => {});
      conn.release();
    }

    const created = await findClientById(candidate.id);
    await refreshClientsBackup(pool);
    return created || candidate;
  }

  const items = await getAllClients();
  let finalCode = explicitCode;
  if (shouldAutoGenerateCode) {
    finalCode = generateNextClientCode(items);
  } else if (
    items.some((c) => normalizeClientCode(c.clientCode).toLowerCase() === finalCode.toLowerCase())
  ) {
    const conflictErr = new Error(
      `Client Code "${finalCode}" is already assigned to another client.`
    );
    conflictErr.statusCode = 409;
    conflictErr.code = 'DUPLICATE_CLIENT_CODE';
    throw conflictErr;
  }

  const saved = { ...item, clientCode: finalCode };
  items.unshift(saved);
  syncJsonBackup(items);
  return saved;
}

const CLIENT_UPDATABLE_COLUMNS = new Set([
  'clientCode',
  'name',
  'companyName',
  'address',
  'website',
  'mobileNumber',
  'email',
  'whatsappNumber',
  'state',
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
  if (!isSafeStringId(id) && !normalizeClientCode(id)) return null;
  const cleanKey = String(id || '').trim();
  const resolvedExisting = await findClientById(cleanKey);
  if (!resolvedExisting) return null;
  const cleanId = resolvedExisting.id;

  const stampedUpdates = {
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  if (stampedUpdates.clientCode !== undefined) {
    const cleanCode = normalizeClientCode(stampedUpdates.clientCode);
    if (!cleanCode) {
      const err = new Error('Client Code is required and cannot be empty.');
      err.statusCode = 400;
      throw err;
    }
    stampedUpdates.clientCode = cleanCode;
  }

  const pool = getPool();
  if (pool) {
    const entries = Object.entries(stampedUpdates).filter(
      ([key]) => CLIENT_UPDATABLE_COLUMNS.has(key) && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)
    );
    if (entries.length === 0) {
      return resolvedExisting;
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

    try {
      const [result] = await pool.execute(
        `UPDATE clients SET ${setClauses} WHERE LOWER(id) = LOWER(?)`,
        values
      );

      if (result.affectedRows === 0) {
        const mergedClient = {
          ...resolvedExisting,
          ...stampedUpdates,
          id: resolvedExisting.id,
          clientCode: stampedUpdates.clientCode || resolvedExisting.clientCode || '',
          createdBy:
            resolvedExisting.createdBy === 'Ticket Sync'
              ? 'Admin User'
              : resolvedExisting.createdBy || 'Admin User',
          status: normalizeClientStatus(
            stampedUpdates.status !== undefined ? stampedUpdates.status : resolvedExisting.status
          ),
          updatedAt: stampedUpdates.updatedAt,
        };
        await pool.execute(CLIENT_UPSERT_SQL, buildClientDbParams(mergedClient));
      }
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        const conflictErr = new Error(
          `Client Code "${stampedUpdates.clientCode || ''}" is already assigned to another client.`
        );
        conflictErr.statusCode = 409;
        conflictErr.code = 'DUPLICATE_CLIENT_CODE';
        throw conflictErr;
      }
      throw err;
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

  if (stampedUpdates.clientCode) {
    const dup = items.find(
      (item, idx) =>
        idx !== index &&
        normalizeClientCode(item.clientCode).toLowerCase() === stampedUpdates.clientCode.toLowerCase()
    );
    if (dup) {
      const conflictErr = new Error(
        `Client Code "${stampedUpdates.clientCode}" is already assigned to another client.`
      );
      conflictErr.statusCode = 409;
      conflictErr.code = 'DUPLICATE_CLIENT_CODE';
      throw conflictErr;
    }
  }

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
  {
    duplicateMode = 'skip',
    autoGenerateMissingCodes = false,
    createdBy = 'Bulk Import',
    existingClientsOverride = null,
    dbPool = undefined,
  } = {}
) {
  const existingClients = Array.isArray(existingClientsOverride)
    ? existingClientsOverride
    : await getAllClients();
  const byMobile = new Map();
  const byClientCode = new Map();
  const usedCodes = buildUsedClientCodeSet(existingClients);
  const seqState = { nextNum: extractMaxClientCodeNumber(existingClients) + 1 };
  let nextNumber = 1001;

  const registerClientIndex = (client) => {
    const normMob = String(client.mobileNumber || '').replace(/\D/g, '');
    if (normMob) {
      byMobile.set(normMob, client);
      if (normMob.length === 12 && normMob.startsWith('91')) {
        byMobile.set(normMob.slice(2), client);
      }
    }
    const normCode = normalizeClientCode(client.clientCode).toLowerCase();
    if (normCode) {
      byClientCode.set(normCode, client);
      usedCodes.add(normCode);
    }
  };

  existingClients.forEach((client) => {
    const match = String(client.id || '').match(/^CLI-(\d+)$/i);
    if (match) {
      nextNumber = Math.max(nextNumber, Number(match[1]) + 1);
    }
    registerClientIndex(client);
  });

  const toInsert = [];
  const toUpdate = [];
  const errors = [];
  const skippedRows = [];
  let skippedCount = 0;
  let generatedCodeCount = 0;
  const now = new Date().toISOString();

  rawRows.forEach((rawInput, idx) => {
    const rowNumber = Number(rawInput?._rowNumber) || idx + 2;
    const raw = stripForbiddenCredentialKeys(rawInput);

    const parsedServices = Array.isArray(raw.services)
      ? raw.services
      : cleanStringArray(raw.services);
    const parsedFeatures = Array.isArray(raw.features)
      ? raw.features
      : cleanStringArray(raw.features);

    const validation = validateCreateOrImportClientRow(
      {
        ...raw,
        services: parsedServices,
        features: parsedFeatures,
      },
      { flexibleDate: true, requireClientCode: false }
    );

    if (!validation.valid) {
      errors.push({
        row: rowNumber,
        clientCode: normalizeClientCode(raw.clientCode),
        reason: validation.error,
        reasons: validation.errors,
      });
      return;
    }

    const clean = validation.normalized;
    const mergedServicesFeatures = Array.from(
      new Set([
        ...clean.services,
        ...clean.features,
        ...cleanStringArray(raw.servicesFeatures),
      ])
    );
    const status = normalizeClientStatus(clean.status);
    const codeKey = clean.clientCode ? clean.clientCode.toLowerCase() : '';
    const canonicalMob =
      clean.mobileDigits.length === 12 && clean.mobileDigits.startsWith('91')
        ? clean.mobileDigits.slice(2)
        : clean.mobileDigits;

    const existingByCode = codeKey ? byClientCode.get(codeKey) : null;
    const existingByMob = byMobile.get(clean.mobileDigits) || byMobile.get(canonicalMob) || null;

    if (existingByCode && existingByMob && existingByCode.id !== existingByMob.id) {
      errors.push({
        row: rowNumber,
        clientCode: clean.clientCode,
        reason: `Conflict: Client Code "${clean.clientCode}" and Mobile "${clean.mobileNumber}" match different existing clients.`,
      });
      return;
    }

    const existing = existingByCode || existingByMob;
    if (existing) {
      if (duplicateMode === 'update') {
        const existingCodeNorm = normalizeClientCode(existing.clientCode);
        if (
          !existingByCode &&
          existingByMob &&
          clean.clientCode &&
          existingCodeNorm &&
          clean.clientCode.toLowerCase() !== existingCodeNorm.toLowerCase()
        ) {
          errors.push({
            row: rowNumber,
            clientCode: clean.clientCode,
            reason: `Conflict: Mobile matches existing Client Code "${existingCodeNorm}"; cannot overwrite with "${clean.clientCode}".`,
          });
          return;
        }
        const resolvedExistingCode =
          existingCodeNorm || clean.clientCode || allocateNextClientCode(usedCodes, seqState);
        const { state, cityState } = normalizeStateValue(
          clean.state || existing.state,
          clean.cityState || existing.cityState
        );
        const updatedRecord = {
          ...existing,
          clientCode: resolvedExistingCode,
          name: clean.name,
          companyName: clean.companyName,
          address: clean.address || existing.address || '',
          website: clean.website || existing.website || '',
          mobileNumber: clean.mobileNumber,
          email: clean.email || existing.email || '',
          whatsappNumber: clean.whatsappNumber || existing.whatsappNumber || '',
          state,
          cityState,
          monthlyRental: clean.monthlyRental,
          registrationDate: clean.registrationDate || existing.registrationDate || '',
          aadhaarNumber: clean.aadhaarNumber || existing.aadhaarNumber || '',
          panNumber: clean.panNumber || existing.panNumber || '',
          gstNumber: clean.gstNumber || existing.gstNumber || '',
          services: clean.services.length > 0 ? clean.services : existing.services || [],
          features: clean.features.length > 0 ? clean.features : existing.features || [],
          servicesFeatures:
            mergedServicesFeatures.length > 0
              ? mergedServicesFeatures
              : existing.servicesFeatures || [],
          status,
          updatedAt: now,
        };
        const existingIdx = toUpdate.findIndex((item) => item.id === existing.id);
        if (existingIdx !== -1) {
          toUpdate[existingIdx] = updatedRecord;
        } else {
          const insertIdx = toInsert.findIndex((item) => item.id === existing.id);
          if (insertIdx !== -1) {
            toInsert[insertIdx] = updatedRecord;
          } else {
            toUpdate.push(updatedRecord);
          }
        }
        registerClientIndex(updatedRecord);
      } else {
        skippedCount++;
        skippedRows.push({
          row: rowNumber,
          clientCode: clean.clientCode,
          reason: existingByCode
            ? `Skipped duplicate Client Code (${clean.clientCode})`
            : `Skipped duplicate Mobile Number (${clean.mobileNumber})`,
        });
      }
      return;
    }

    let finalCode = clean.clientCode;
    let isGenerated = false;
    if (!finalCode) {
      if (!autoGenerateMissingCodes) {
        errors.push({
          row: rowNumber,
          clientCode: '',
          reason: 'Client Code is required (enable auto-generation for blank Client Codes).',
        });
        return;
      }
      finalCode = allocateNextClientCode(usedCodes, seqState);
      isGenerated = true;
      generatedCodeCount++;
    }

    const newClient = {
      id: `CLI-${nextNumber++}`,
      _autoGeneratedCode: isGenerated,
      clientCode: finalCode,
      name: clean.name,
      companyName: clean.companyName,
      address: clean.address,
      website: clean.website,
      mobileNumber: clean.mobileNumber,
      email: clean.email,
      whatsappNumber: clean.whatsappNumber,
      state: clean.state,
      cityState: clean.cityState,
      monthlyRental: clean.monthlyRental,
      registrationDate: clean.registrationDate,
      aadhaarNumber: clean.aadhaarNumber,
      panNumber: clean.panNumber,
      gstNumber: clean.gstNumber,
      services: clean.services,
      features: clean.features,
      servicesFeatures: mergedServicesFeatures,
      status,
      createdAt: now,
      updatedAt: now,
      createdBy,
      ticketCount: 0,
      tickets: [],
    };

    toInsert.push(newClient);
    registerClientIndex(newClient);
  });

  const pool = dbPool !== undefined ? dbPool : getPool();
  const pendingWrites = [...toInsert, ...toUpdate];
  if (pool && pendingWrites.length > 0) {
    const conn = await pool.getConnection();
    let heldLock = false;
    try {
      if (typeof conn.query === 'function') {
        await conn.query('SELECT GET_LOCK(?, 10)', [CLIENT_CODE_LOCK_NAME]);
        heldLock = true;
        // Re-sync generated IDs and codes with latest DB rows under advisory lock
        const [liveRows] = await conn.query('SELECT id, clientCode FROM clients');
        const liveUsedCodes = buildUsedClientCodeSet(liveRows);
        const liveSeq = { nextNum: extractMaxClientCodeNumber(liveRows) + 1 };
        let liveNextCli = liveRows.reduce((max, r) => {
          const m = String(r.id || '').match(/^CLI-(\d+)$/i);
          return m ? Math.max(max, Number(m[1])) : max;
        }, 1000) + 1;

        for (const doc of toInsert) {
          if (liveRows.some((r) => String(r.id).toLowerCase() === String(doc.id).toLowerCase())) {
            doc.id = `CLI-${liveNextCli++}`;
          }
          if (doc._autoGeneratedCode) {
            if (liveUsedCodes.has(String(doc.clientCode).toLowerCase())) {
              doc.clientCode = allocateNextClientCode(liveUsedCodes, liveSeq);
            } else {
              liveUsedCodes.add(String(doc.clientCode).toLowerCase());
            }
          }
        }
      }

      await conn.beginTransaction();
      for (const doc of pendingWrites) {
        await conn.execute(CLIENT_UPSERT_SQL, buildClientDbParams(doc));
      }
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      if (txErr?.code === 'ER_DUP_ENTRY') {
        const conflictErr = new Error(
          'Bulk import aborted because a duplicate Client Code already exists in the database.'
        );
        conflictErr.statusCode = 409;
        conflictErr.code = 'DUPLICATE_CLIENT_CODE';
        throw conflictErr;
      }
      throw txErr;
    } finally {
      if (heldLock && typeof conn.query === 'function') {
        await conn.query('SELECT RELEASE_LOCK(?)', [CLIENT_CODE_LOCK_NAME]).catch(() => {});
      }
      conn.release();
    }
    if (!Array.isArray(existingClientsOverride)) {
      for (const doc of pendingWrites) {
        await clearDeletedClientSyncKeys(doc, pool);
      }
      await refreshClientsBackup(pool);
    }
  } else if (!pool && pendingWrites.length > 0) {
    if (!Array.isArray(existingClientsOverride)) {
      for (const doc of pendingWrites) {
        await clearDeletedClientSyncKeys(doc, null);
      }
      const updateMap = new Map(toUpdate.map((u) => [u.id, u]));
      const updatedList = existingClients.map((c) => updateMap.get(c.id) || c);
      const finalClients = [...toInsert.reverse(), ...updatedList];
      syncJsonBackup(finalClients);
    }
  }

  return {
    importedCount: toInsert.length,
    updatedCount: toUpdate.length,
    skippedCount,
    generatedCodeCount,
    failedCount: errors.length,
    errorCount: errors.length,
    errors,
    skippedRows,
    importedClients: toInsert.map(({ _autoGeneratedCode, ...client }) =>
      redactClientForViewer(client, { isAdmin: true, includeRawKyc: false })
    ),
    updatedClients: toUpdate.map((client) =>
      redactClientForViewer(client, { isAdmin: true, includeRawKyc: false })
    ),
  };
}
