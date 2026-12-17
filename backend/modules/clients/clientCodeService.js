import { normalizeClientCode, CLIENT_CODE_REGEX } from './clientService.js';

export const CLIENT_CODE_PREFIX = 'CL';
export const CLIENT_CODE_PAD_WIDTH = 3;
export const CLIENT_CODE_UNIQUE_INDEX = 'unique_client_code';
export const CLIENT_CODE_LEGACY_INDEX = 'idx_clients_clientCode';
export const CLIENT_CODE_LOCK_NAME = 'ri_desk_client_code_gen';

/**
 * Formats a sequential positive integer into a canonical Client Code (e.g. CL001, CL285).
 */
export function formatSequentialClientCode(num) {
  const safeNum = Math.max(1, Math.trunc(Number(num) || 1));
  return `${CLIENT_CODE_PREFIX}${String(safeNum).padStart(CLIENT_CODE_PAD_WIDTH, '0')}`;
}

/**
 * Extracts the highest numeric sequence across CL### or CL-### Client Codes.
 */
export function extractMaxClientCodeNumber(clientsOrCodes = []) {
  let maxNum = 0;
  for (const entry of Array.isArray(clientsOrCodes) ? clientsOrCodes : []) {
    const rawCode =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object'
        ? entry.clientCode
        : '';
    const code = normalizeClientCode(rawCode);
    const match = /^CL-?(\d+)$/i.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return maxNum;
}

/**
 * Builds a lowercase Set of all normalized non-empty Client Codes already in use.
 */
export function buildUsedClientCodeSet(clientsOrCodes = []) {
  const used = new Set();
  for (const entry of Array.isArray(clientsOrCodes) ? clientsOrCodes : []) {
    const rawCode =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object'
        ? entry.clientCode
        : '';
    const code = normalizeClientCode(rawCode).toLowerCase();
    if (code) {
      used.add(code);
    }
  }
  return used;
}

/**
 * Allocates the next unique sequential Client Code not present in `usedLowerSet`,
 * mutating `usedLowerSet` and `seqState.nextNum` so batch callers never collide.
 */
export function allocateNextClientCode(usedLowerSet, seqState = null) {
  const state = seqState || { nextNum: 1 };
  if (!Number.isFinite(state.nextNum) || state.nextNum < 1) {
    state.nextNum = 1;
  }

  while (true) {
    const candidate = formatSequentialClientCode(state.nextNum);
    state.nextNum += 1;
    const key = candidate.toLowerCase();
    if (!usedLowerSet.has(key)) {
      usedLowerSet.add(key);
      return candidate;
    }
  }
}

/**
 * Convenience single-shot generator for creating a new client from an array of existing clients.
 */
export function generateNextClientCode(existingClients = []) {
  const used = buildUsedClientCodeSet(existingClients);
  const nextNum = extractMaxClientCodeNumber(existingClients) + 1;
  return allocateNextClientCode(used, { nextNum });
}

/**
 * Computes a lossless, deterministic cleanup plan for existing `clients` rows so:
 * - Every valid first-seen Client Code is preserved intact.
 * - Any duplicate non-empty code receives a newly generated unique sequential code (earlier row wins).
 * - Any NULL, empty, or whitespace-only code receives a newly generated unique sequential code.
 * - Zero rows are deleted.
 */
export function resolveClientCodeCleanupPlan(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const used = new Set();
  const seqState = { nextNum: extractMaxClientCodeNumber(list) + 1 };

  const updates = [];
  const missingFixed = [];
  const duplicatesResolved = [];
  const normalizedWhitespace = [];

  // Process earliest records first so original owners always keep their existing valid codes
  const ordered = list.slice().sort((a, b) => {
    const tA = Date.parse(a?.createdAt || '') || 0;
    const tB = Date.parse(b?.createdAt || '') || 0;
    if (tA !== tB) return tA - tB;
    return String(a?.id || '').localeCompare(String(b?.id || ''), undefined, { numeric: true });
  });

  // Pass 1: Reserve all valid non-empty unique codes and flag duplicates for re-assignment
  const duplicateRows = [];
  const missingRows = [];

  for (const row of ordered) {
    const rawCode = row?.clientCode ?? '';
    const trimmed = normalizeClientCode(rawCode);
    if (!trimmed) {
      missingRows.push(row);
      continue;
    }

    const key = trimmed.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      if (String(rawCode) !== trimmed) {
        const record = {
          id: String(row.id),
          companyName: String(row.companyName || ''),
          name: String(row.name || ''),
          oldCode: String(rawCode),
          newCode: trimmed,
          reason: 'whitespace_normalized',
        };
        updates.push(record);
        normalizedWhitespace.push(record);
      }
    } else {
      duplicateRows.push(row);
    }
  }

  // Pass 2: Assign guaranteed unique sequential CL### codes to duplicates, then missing rows
  for (const row of duplicateRows) {
    const newCode = allocateNextClientCode(used, seqState);
    const record = {
      id: String(row.id),
      companyName: String(row.companyName || ''),
      name: String(row.name || ''),
      oldCode: String(row.clientCode ?? ''),
      newCode,
      reason: 'duplicate',
    };
    updates.push(record);
    duplicatesResolved.push(record);
  }

  for (const row of missingRows) {
    const newCode = allocateNextClientCode(used, seqState);
    const record = {
      id: String(row.id),
      companyName: String(row.companyName || ''),
      name: String(row.name || ''),
      oldCode: String(row.clientCode ?? ''),
      newCode,
      reason: 'missing',
    };
    updates.push(record);
    missingFixed.push(record);
  }

  return {
    totalClients: list.length,
    missingCount: missingFixed.length,
    duplicateCount: duplicatesResolved.length,
    whitespaceNormalizedCount: normalizedWhitespace.length,
    updates,
    missingFixed,
    duplicatesResolved,
  };
}

/**
 * Idempotent MySQL migration that backfills missing/duplicate clientCode values in a transaction
 * and enforces the `unique_client_code` UNIQUE constraint (+ non-empty CHECK where supported).
 */
export async function migrateAndEnforceUniqueClientCode(pool) {
  if (!pool) return null;

  const conn = await pool.getConnection();
  let plan;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      'SELECT id, clientCode, companyName, name, createdAt FROM clients ORDER BY createdAt ASC, id ASC FOR UPDATE'
    );
    plan = resolveClientCodeCleanupPlan(rows);
    const nowIso = new Date().toISOString();

    for (const item of plan.updates) {
      await conn.execute(
        'UPDATE clients SET clientCode = ?, updatedAt = ? WHERE id = ?',
        [item.newCode, nowIso, item.id]
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  // Enforce non-nullable WITHOUT empty-string default and ensure UNIQUE constraint exists
  const [cols] = await pool.query("SHOW COLUMNS FROM clients LIKE 'clientCode'");
  const colInfo = cols?.[0];
  if (colInfo && (String(colInfo.Null).toUpperCase() === 'YES' || colInfo.Default === '')) {
    await pool.query('ALTER TABLE clients MODIFY COLUMN clientCode VARCHAR(64) NOT NULL');
  }

  const [indexes] = await pool.query('SHOW INDEX FROM clients');
  const hasUniqueCodeIndex = indexes.some(
    (idx) => String(idx.Column_name) === 'clientCode' && Number(idx.Non_unique) === 0
  );
  const hasNamedUnique = indexes.some(
    (idx) => String(idx.Key_name) === CLIENT_CODE_UNIQUE_INDEX && Number(idx.Non_unique) === 0
  );

  if (!hasNamedUnique) {
    if (!hasUniqueCodeIndex) {
      await pool.query(
        `ALTER TABLE clients ADD CONSTRAINT ${CLIENT_CODE_UNIQUE_INDEX} UNIQUE (clientCode)`
      );
    }
  }

  // Drop redundant non-unique index on clientCode once unique index exists
  const hasLegacyNonUnique = indexes.some(
    (idx) => String(idx.Key_name) === CLIENT_CODE_LEGACY_INDEX && Number(idx.Non_unique) === 1
  );
  if (hasLegacyNonUnique) {
    try {
      await pool.query(`ALTER TABLE clients DROP INDEX ${CLIENT_CODE_LEGACY_INDEX}`);
    } catch {
      // Non-fatal if another constraint references it
    }
  }

  // Enforce non-empty trimmed check constraint on engines that support it (MariaDB 10.2+, MySQL 8.0.16+)
  try {
    const [constraints] = await pool.query(
      `SELECT CONSTRAINT_NAME
       FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'clients'
         AND CONSTRAINT_NAME = 'chk_clients_clientCode_nonempty'`
    );
    if (!Array.isArray(constraints) || constraints.length === 0) {
      await pool.query(
        'ALTER TABLE clients ADD CONSTRAINT chk_clients_clientCode_nonempty CHECK (CHAR_LENGTH(TRIM(clientCode)) > 0)'
      );
    }
  } catch {
    // Gracefully skip on older MySQL versions without enforceable CHECK constraints
  }

  // Final post-migration integrity check
  const [[blankCheck]] = await pool.query(
    "SELECT COUNT(*) AS cnt FROM clients WHERE clientCode IS NULL OR TRIM(clientCode) = ''"
  );
  const [dupCheck] = await pool.query(
    'SELECT UPPER(TRIM(clientCode)) AS normCode, COUNT(*) AS cnt FROM clients GROUP BY UPPER(TRIM(clientCode)) HAVING cnt > 1'
  );

  const [finalIndexes] = await pool.query('SHOW INDEX FROM clients');
  const uniqueVerified = finalIndexes.some(
    (idx) => String(idx.Column_name) === 'clientCode' && Number(idx.Non_unique) === 0
  );

  return {
    ...plan,
    remainingBlanks: Number(blankCheck?.cnt || 0),
    remainingDuplicates: Array.isArray(dupCheck) ? dupCheck.length : 0,
    uniqueVerified,
  };
}

export function isValidClientCodeFormat(code) {
  const s = normalizeClientCode(code);
  return Boolean(s && CLIENT_CODE_REGEX.test(s));
}
