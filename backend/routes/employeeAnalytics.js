import express from 'express';
import { getPool } from '../config/db.js';
import { requireAdmin } from '../middleware/verifyToken.js';
import { parsePositiveInt } from '../utils/inputValidation.js';
import {
  buildEmployeeAnalytics,
  buildEmployeeHistoryReport,
  parseEmployeeAnalyticsPeriod,
} from '../modules/analytics/employeeAnalyticsService.js';

const HISTORY_PAGE_SIZE = 50;

export function createEmployeeAnalyticsRouter({ getDbPool = getPool } = {}) {
  const router = express.Router();

  router.get('/', requireAdmin, async (req, res) => {
    try {
      const range = parseEmployeeAnalyticsPeriod(req.query || {});
      const pool = getDbPool();
      if (!pool) {
        return res.status(503).json({
          error: 'Employee analytics are unavailable while the database is disconnected.',
        });
      }

      const currentYear = new Date().getUTCFullYear();
      const [employeeResult, ticketResult, yearResult] = await Promise.all([
        pool.execute(
          `SELECT id, name, designation, status
           FROM users
           WHERE role = 'employee'
           ORDER BY name ASC, id ASC`
        ),
        pool.execute(
          `SELECT t.id, t.status, t.createdAt, t.resolvedAt,
                  t.assignedToId, t.assignedEmployeeId, t.assignedTo
           FROM tickets AS t
           WHERE (t.createdAt >= ? AND t.createdAt < ?)
              OR (LOWER(TRIM(t.status)) = 'resolved'
                  AND t.resolvedAt >= ?
                  AND t.resolvedAt < ?)
           ORDER BY t.createdAt ASC, t.id ASC`,
          [range.startAt, range.endAt, range.startAt, range.endAt]
        ),
        pool.execute(
          `SELECT DISTINCT ticketYear AS year FROM (
             SELECT LEFT(t.createdAt, 4) AS ticketYear
             FROM tickets AS t
             WHERE t.createdAt >= ? AND t.createdAt < ?
             UNION
             SELECT LEFT(t.resolvedAt, 4) AS ticketYear
             FROM tickets AS t
             WHERE LOWER(TRIM(t.status)) = 'resolved'
               AND t.resolvedAt >= ? AND t.resolvedAt < ?
           ) AS ticket_years
           ORDER BY year DESC`,
          [
            '1900-01-01T00:00:00.000Z',
            new Date(Date.UTC(currentYear + 1, 0, 1)).toISOString(),
            '1900-01-01T00:00:00.000Z',
            new Date(Date.UTC(currentYear + 1, 0, 1)).toISOString(),
          ]
        ),
      ]);

      const report = buildEmployeeAnalytics(employeeResult[0], ticketResult[0], range);
      report.availableYears = [
        ...new Set([
          currentYear,
          ...yearResult[0]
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
      console.error('Employee analytics query error:', error);
      return res.status(500).json({ error: 'Failed to load employee analytics.' });
    }
  });

  router.get('/employees/:employeeId/tickets', requireAdmin, async (req, res) => {
    try {
      const employeeId = parsePositiveInt(req.params.employeeId);
      if (!employeeId) {
        return res.status(400).json({ error: 'Invalid employee ID.' });
      }

      const range = parseEmployeeAnalyticsPeriod(req.query || {});
      const pageValue = String(req.query.page || '1');
      if (!/^\d{1,5}$/.test(pageValue)) {
        return res.status(400).json({ error: 'Page must be a positive integer.' });
      }
      const page = Number(pageValue);
      if (page < 1 || page > 10000) {
        return res.status(400).json({ error: 'Page is outside the supported range.' });
      }

      const pool = getDbPool();
      if (!pool) {
        return res.status(503).json({
          error: 'Employee analytics are unavailable while the database is disconnected.',
        });
      }

      const [employeeRows] = await pool.execute(
        `SELECT id, name, designation, status
         FROM users
         WHERE id = ? AND role = 'employee'
         LIMIT 1`,
        [employeeId]
      );
      const employee = employeeRows?.[0] || null;
      if (!employee) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const offset = (page - 1) * HISTORY_PAGE_SIZE;
      const safeLimit = HISTORY_PAGE_SIZE + 1;
      const safeOffset = Math.max(0, Math.trunc(offset));

      const [[periodRows], [ticketRows]] = await Promise.all([
        pool.execute(
          `SELECT t.id, t.status, t.priority, t.createdAt, t.resolvedAt,
                  t.assignedToId, t.assignedEmployeeId
           FROM tickets AS t
           WHERE (t.assignedToId = ? OR t.assignedEmployeeId = ?)
             AND (
               (t.createdAt >= ? AND t.createdAt < ?)
               OR (
                 LOWER(TRIM(t.status)) = 'resolved'
                 AND t.resolvedAt >= ?
                 AND t.resolvedAt < ?
               )
             )
           ORDER BY t.resolvedAt DESC, t.id DESC`,
          [employeeId, employeeId, range.startAt, range.endAt, range.startAt, range.endAt]
        ),
        pool.execute(
          `SELECT t.id, t.subject, t.status, t.priority,
                  t.companyName, t.client, t.customer,
                  t.createdAt, t.resolvedAt, t.updatedAt
           FROM tickets AS t
           WHERE (t.assignedToId = ? OR t.assignedEmployeeId = ?)
             AND LOWER(TRIM(t.status)) = 'resolved'
             AND t.resolvedAt >= ?
             AND t.resolvedAt < ?
           ORDER BY t.resolvedAt DESC, t.id DESC
           LIMIT ${safeLimit} OFFSET ${safeOffset}`,
          [employeeId, employeeId, range.startAt, range.endAt]
        ),
      ]);

      const historyReport = buildEmployeeHistoryReport(employee, periodRows, ticketRows, range, {
        page,
        pageSize: HISTORY_PAGE_SIZE,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json(historyReport);
    } catch (error) {
      if (error?.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Employee ticket history error:', error);
      return res.status(500).json({ error: 'Failed to load employee ticket history.' });
    }
  });

  return router;
}

export default createEmployeeAnalyticsRouter();
