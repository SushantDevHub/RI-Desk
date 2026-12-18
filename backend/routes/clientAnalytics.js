import express from 'express';
import { getPool } from '../config/db.js';
import { authenticate } from '../middleware/verifyToken.js';
import { isSafeStringId } from '../utils/inputValidation.js';
import { findClientById, loadDeletedSyncKeysMap } from '../utils/clientStore.js';
import {
  buildClientAnalytics,
  buildClientHistoryReport,
  buildTicketVisibilityFilter,
  getClientHistoryIdentity,
  parseClientAnalyticsPeriod,
} from '../modules/analytics/clientAnalyticsService.js';

const HISTORY_PAGE_SIZE = 50;

function parseClientKey(value) {
  if (typeof value !== 'string') return null;
  const separator = value.indexOf(':');
  if (separator < 1) return null;

  const type = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (!['client', 'ticket'].includes(type) || !isSafeStringId(id)) return null;
  return { type, id };
}

function normalizeSqlMobile(column) {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(TRIM(${column}), '+', ''), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), '/', '')`;
}

function buildClientTicketMatch(
  identity,
  { isRegisteredClient = false, requireNameOnSharedContact = false } = {}
) {
  const legacyClauses = [];
  const legacyParams = [];

  const nonConflictingEmailClause = identity.email
    ? `(COALESCE(NULLIF(TRIM(t.clientEmail), ''), NULLIF(TRIM(t.customerEmail), ''), NULLIF(TRIM(t.email), ''), '') = '' OR LOWER(TRIM(COALESCE(NULLIF(TRIM(t.clientEmail), ''), NULLIF(TRIM(t.customerEmail), ''), NULLIF(TRIM(t.email), ''), ''))) = ?)`
    : '';

  const nameMatchClause =
    identity.names.length > 0
      ? `(${['t.client', 't.customer', 't.companyName']
          .map((col) => `LOWER(TRIM(COALESCE(${col}, ''))) IN (${identity.names.map(() => '?').join(', ')})`)
          .join(' OR ')})`
      : '';

  if (identity.mobile) {
    for (const column of ['t.clientMobile', 't.customerMobile']) {
      if (requireNameOnSharedContact && nameMatchClause) {
        legacyClauses.push(`(${normalizeSqlMobile(column)} = ? AND ${nameMatchClause})`);
        legacyParams.push(identity.mobile, ...identity.names, ...identity.names, ...identity.names);
      } else if (nonConflictingEmailClause && nameMatchClause) {
        legacyClauses.push(
          `(${normalizeSqlMobile(column)} = ? AND (${nonConflictingEmailClause} OR ${nameMatchClause}))`
        );
        legacyParams.push(
          identity.mobile,
          identity.email,
          ...identity.names,
          ...identity.names,
          ...identity.names
        );
      } else if (nonConflictingEmailClause) {
        legacyClauses.push(`(${normalizeSqlMobile(column)} = ? AND ${nonConflictingEmailClause})`);
        legacyParams.push(identity.mobile, identity.email);
      } else {
        legacyClauses.push(`${normalizeSqlMobile(column)} = ?`);
        legacyParams.push(identity.mobile);
      }
    }
  }

  if (identity.email) {
    for (const column of ['t.clientEmail', 't.customerEmail', 't.email']) {
      if (requireNameOnSharedContact && nameMatchClause) {
        legacyClauses.push(`(LOWER(TRIM(${column})) = ? AND ${nameMatchClause})`);
        legacyParams.push(identity.email, ...identity.names, ...identity.names, ...identity.names);
      } else {
        legacyClauses.push(`LOWER(TRIM(${column})) = ?`);
        legacyParams.push(identity.email);
      }
    }
  }

  if (identity.names.length > 0) {
    const contactlessTicket =
      `COALESCE(NULLIF(TRIM(t.clientMobile), ''), NULLIF(TRIM(t.customerMobile), ''), '') = '' ` +
      `AND COALESCE(NULLIF(TRIM(t.clientEmail), ''), NULLIF(TRIM(t.customerEmail), ''), NULLIF(TRIM(t.email), ''), '') = ''`;
    for (const column of ['t.client', 't.customer', 't.companyName']) {
      for (const name of identity.names) {
        legacyClauses.push(`(${contactlessTicket} AND LOWER(TRIM(${column})) = ?)`);
        legacyParams.push(name);
      }
    }
  }

  if (!isRegisteredClient) {
    if (!legacyClauses.length) return { clause: '1 = 0', params: [] };
    return {
      clause: `(COALESCE(NULLIF(TRIM(t.clientId), ''), '') = '' AND COALESCE(NULLIF(TRIM(t.clientCode), ''), '') = '' AND (${legacyClauses.join(' OR ')}))`,
      params: legacyParams,
    };
  }

  const directClauses = [];
  const directParams = [];

  if (identity.clientId) {
    directClauses.push(`TRIM(COALESCE(t.clientId, '')) = ?`);
    directParams.push(identity.clientId);
  }

  if (identity.clientCode) {
    directClauses.push(
      `(COALESCE(NULLIF(TRIM(t.clientId), ''), '') = '' AND LOWER(TRIM(COALESCE(t.clientCode, ''))) = ?)`
    );
    directParams.push(identity.clientCode.toLowerCase());
  }

  if (legacyClauses.length > 0) {
    directClauses.push(
      `(COALESCE(NULLIF(TRIM(t.clientId), ''), '') = '' AND COALESCE(NULLIF(TRIM(t.clientCode), ''), '') = '' AND (${legacyClauses.join(' OR ')}))`
    );
    directParams.push(...legacyParams);
  }

  return {
    clause: directClauses.length ? directClauses.join(' OR ') : '1 = 0',
    params: directParams,
  };
}

export function createClientAnalyticsRouter({
  getDbPool = getPool,
  loadDeletedSyncKeys = loadDeletedSyncKeysMap,
} = {}) {
  const router = express.Router();

router.get('/clients/:clientKey/tickets', authenticate, async (req, res) => {
  try {
    const visibility = buildTicketVisibilityFilter(req.user);
    const range = parseClientAnalyticsPeriod(req.query || {});
    const pool = getDbPool();
    if (!pool) {
      return res.status(503).json({ error: 'Client analytics are unavailable while the database is disconnected.' });
    }

    const clientKey = parseClientKey(req.params.clientKey);
    if (!clientKey) {
      return res.status(400).json({ error: 'Invalid client history key.' });
    }

    const pageValue = String(req.query.page || '1');
    if (!/^\d{1,5}$/.test(pageValue)) {
      return res.status(400).json({ error: 'Page must be a positive integer.' });
    }
    const page = Number(pageValue);
    if (page < 1 || page > 10000) {
      return res.status(400).json({ error: 'Page is outside the supported range.' });
    }

    let identitySource;
    if (clientKey.type === 'client') {
      identitySource = await findClientById(clientKey.id);
      if (!identitySource) {
        return res.status(404).json({ error: 'Client not found.' });
      }
    } else {
      const [ticketRows] = await pool.execute(
        `SELECT id, clientId, clientCode, companyName, client, customer,
                clientMobile, customerMobile, clientEmail, customerEmail, email,
                createdAt, createdById, assignedToId, assignedEmployeeId, assignedTo
         FROM tickets AS t
         WHERE t.id = ? AND ${visibility.clause}
         LIMIT 1`,
        [clientKey.id, ...visibility.params]
      );
      identitySource = ticketRows[0] || null;
      if (!identitySource) {
        return res.status(404).json({ error: 'Client history not found.' });
      }
      const deletedMap = await loadDeletedSyncKeys(pool);
      if (deletedMap && deletedMap[`ticket:${String(identitySource.id)}`]) {
        const deletedTs = Date.parse(deletedMap[`ticket:${String(identitySource.id)}`]);
        const createdTs = Date.parse(identitySource.createdAt || '');
        if (Number.isFinite(deletedTs) && (!Number.isFinite(createdTs) || createdTs <= deletedTs)) {
          return res.status(404).json({ error: 'Client history not found.' });
        }
      }
    }

    const identity = getClientHistoryIdentity(
      identitySource,
      clientKey.type === 'client'
    );
    if (!identity.clientId && !identity.clientCode && !identity.mobile && !identity.email && identity.names.length === 0) {
      return res.status(404).json({ error: 'Client history not found.' });
    }

    let requireNameOnSharedContact = false;
    if (clientKey.type === 'client' && (identity.mobile || identity.email)) {
      const [otherClients] = await pool.execute(
        `SELECT id, mobileNumber, whatsappNumber, email
         FROM clients
         WHERE id <> ?`,
        [identitySource.id]
      );
      requireNameOnSharedContact = (Array.isArray(otherClients) ? otherClients : []).some(
        (other) => {
          const otherIdentity = getClientHistoryIdentity(other, true);
          return (
            (identity.mobile && otherIdentity.mobile === identity.mobile) ||
            (identity.email && otherIdentity.email === identity.email)
          );
        }
      );
    }

    const match = buildClientTicketMatch(identity, {
      isRegisteredClient: clientKey.type === 'client',
      requireNameOnSharedContact,
    });
    const offset = (page - 1) * HISTORY_PAGE_SIZE;
    const safeLimit = HISTORY_PAGE_SIZE + 1;
    const safeOffset = Math.max(0, Math.trunc(offset));
    const [[periodRows], [ticketRows]] = await Promise.all([
      pool.execute(
        `SELECT t.id, t.status, t.priority, t.createdAt
         FROM tickets AS t
         WHERE (${match.clause})
           AND ${visibility.clause}
           AND t.createdAt >= ?
           AND t.createdAt < ?
         ORDER BY t.createdAt DESC, t.id DESC`,
        [...match.params, ...visibility.params, range.startAt, range.endAt]
      ),
      pool.execute(
        `SELECT t.id, t.subject, t.status, t.priority, t.createdAt, t.resolvedAt, t.updatedAt
         FROM tickets AS t
         WHERE (${match.clause})
           AND ${visibility.clause}
           AND t.createdAt >= ?
           AND t.createdAt < ?
         ORDER BY t.createdAt DESC, t.id DESC
         LIMIT ${safeLimit} OFFSET ${safeOffset}`,
        [...match.params, ...visibility.params, range.startAt, range.endAt]
      ),
    ]);

    const historyReport = buildClientHistoryReport(periodRows, ticketRows, range, {
      page,
      pageSize: HISTORY_PAGE_SIZE,
    });
    if (identitySource?.clientCode) {
      historyReport.clientCode = String(identitySource.clientCode).trim();
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json(historyReport);
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('Client ticket history error:', error);
    return res.status(500).json({ error: 'Failed to load client ticket history.' });
  }
});

router.get('/clients', authenticate, async (req, res) => {
  try {
    const range = parseClientAnalyticsPeriod(req.query || {});
    const visibility = buildTicketVisibilityFilter(req.user);
    const pool = getDbPool();
    if (!pool) {
      return res.status(503).json({ error: 'Client analytics are unavailable while the database is disconnected.' });
    }

    const [clientResult, ticketResult, deletedSyncMap] = await Promise.all([
      pool.execute(
        `SELECT id, clientCode, name, companyName, mobileNumber, email, whatsappNumber, status
         FROM clients
         ORDER BY name ASC, id ASC`
      ),
      pool.execute(
        `SELECT t.id, t.status, t.clientId, t.clientCode, t.companyName,
                t.client, t.customer,
                t.clientMobile, t.customerMobile,
                t.clientEmail, t.customerEmail, t.email, t.createdAt
         FROM tickets AS t
         WHERE t.createdAt >= ? AND t.createdAt < ?
           AND ${visibility.clause}
         ORDER BY t.createdAt ASC, t.id ASC`,
        [range.startAt, range.endAt, ...visibility.params]
      ),
      loadDeletedSyncKeys(pool),
    ]);

    const currentYear = new Date().getUTCFullYear();
    const [yearResult] = await pool.execute(
      `SELECT DISTINCT LEFT(t.createdAt, 4) AS year
       FROM tickets AS t
       WHERE t.createdAt >= ? AND t.createdAt < ?
         AND ${visibility.clause}
       ORDER BY year DESC`,
      [
        '1900-01-01T00:00:00.000Z',
        new Date(Date.UTC(currentYear + 1, 0, 1)).toISOString(),
        ...visibility.params,
      ]
    );
    const report = buildClientAnalytics(clientResult[0], ticketResult[0], range, deletedSyncMap);
    report.availableYears = [
      ...new Set([
        currentYear,
        ...yearResult
          .map((row) => Number(row.year))
          .filter((year) => Number.isInteger(year) && year >= 1900 && year <= currentYear),
      ]),
    ].sort((a, b) => b - a);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(report);
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('Client analytics query error:', error);
    return res.status(500).json({ error: 'Failed to load client analytics.' });
  }
});

  return router;
}

export default createClientAnalyticsRouter();
