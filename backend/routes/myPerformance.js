import express from 'express';
import { getPool } from '../config/db.js';
import { authenticate } from '../middleware/verifyToken.js';
import {
  buildEmployeeHistoryReport,
  parseEmployeeAnalyticsPeriod,
} from '../modules/analytics/employeeAnalyticsService.js';
import {
  buildMyPerformanceReport,
  getMyPerformanceYearRange,
} from '../modules/analytics/myPerformanceService.js';

const HISTORY_PAGE_SIZE = 50;

function getAuthenticatedEmployeeId(user) {
  if (user?.role !== 'employee') {
    const error = new Error('Employee access required.');
    error.statusCode = 403;
    throw error;
  }

  const employeeId = String(user.id ?? '').trim();
  if (!/^\d+$/.test(employeeId) || Number(employeeId) < 1) {
    const error = new Error('A valid employee account is required.');
    error.statusCode = 403;
    throw error;
  }
  return employeeId;
}

export function createMyPerformanceRouter({ getDbPool = getPool } = {}) {
  const router = express.Router();

  router.get('/', authenticate, async (req, res) => {
    try {
      const employeeId = getAuthenticatedEmployeeId(req.user);

      const range = parseEmployeeAnalyticsPeriod(req.query || {});
      const trendMonth = Number(req.query.month ?? new Date().getUTCMonth() + 1);
      if (!Number.isInteger(trendMonth) || trendMonth < 1 || trendMonth > 12) {
        return res.status(400).json({ error: 'Month must be between 1 and 12.' });
      }

      const pool = getDbPool();
      if (!pool) {
        return res.status(503).json({
          error: 'My Performance is unavailable while the database is disconnected.',
        });
      }

      const trendRange = getMyPerformanceYearRange(range.year);
      const ticketRange = range.period === 'yearly'
        ? { startAt: trendRange.startAt, endAt: trendRange.endAt }
        : { startAt: range.startAt, endAt: range.endAt };
      const [ticketResult, trendResult, yearResult] = await Promise.all([
        pool.execute(
          `SELECT id, subject, status, priority, createdAt, updatedAt,
                  resolvedAt, resolvedById, assignedToId, assignedEmployeeId
           FROM tickets
           WHERE (
             ((assignedToId = ? OR assignedEmployeeId = ?)
               AND createdAt >= ? AND createdAt < ?)
             OR ((assignedToId = ? OR assignedEmployeeId = ?)
               AND LOWER(TRIM(status)) = 'resolved' AND resolvedAt >= ? AND resolvedAt < ?)
             OR (resolvedById = ? AND resolvedAt >= ? AND resolvedAt < ?)
           )
           ORDER BY updatedAt DESC, id DESC`,
          [
            employeeId, employeeId, ticketRange.startAt, ticketRange.endAt,
            employeeId, employeeId, ticketRange.startAt, ticketRange.endAt,
            employeeId, ticketRange.startAt, ticketRange.endAt,
          ]
        ),
        pool.execute(
          `SELECT resolvedAt, status, assignedToId, assignedEmployeeId
           FROM tickets
           WHERE (assignedToId = ? OR assignedEmployeeId = ?)
             AND LOWER(TRIM(status)) = 'resolved'
             AND resolvedAt >= ? AND resolvedAt < ?`,
          [employeeId, employeeId, trendRange.startAt, trendRange.endAt]
        ),
        pool.execute(
          `SELECT ticketYear FROM (
             SELECT LEFT(createdAt, 4) AS ticketYear
             FROM tickets
             WHERE (assignedToId = ? OR assignedEmployeeId = ?)
             UNION
             SELECT LEFT(resolvedAt, 4) AS ticketYear
             FROM tickets
             WHERE resolvedById = ?
           ) AS employee_years
           WHERE ticketYear REGEXP '^[0-9]{4}$'
           ORDER BY ticketYear DESC`,
          [employeeId, employeeId, employeeId]
        ),
      ]);

      const report = buildMyPerformanceReport(
        employeeId,
        ticketResult[0],
        trendResult[0],
        range,
        trendMonth
      );
      const currentYear = new Date().getUTCFullYear();
      report.availableYears = [
        ...new Set([
          currentYear,
          ...yearResult[0]
            .map((row) => Number(row.ticketYear))
            .filter((year) => Number.isInteger(year) && year >= 1900 && year <= currentYear),
        ]),
      ].sort((a, b) => b - a);

      res.setHeader('Cache-Control', 'no-store');
      return res.json(report);
    } catch (error) {
      if (error?.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('My Performance query error:', error);
      return res.status(500).json({ error: 'Failed to load My Performance.' });
    }
  });

  router.get('/tickets', authenticate, async (req, res) => {
    try {
      const employeeId = getAuthenticatedEmployeeId(req.user);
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
          error: 'My Performance is unavailable while the database is disconnected.',
        });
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

      const historyReport = buildEmployeeHistoryReport(
        {
          id: employeeId,
          name: req.user.name || 'Employee',
          designation: req.user.designation || '',
          status: req.user.status || 'active',
        },
        periodRows,
        ticketRows,
        range,
        { page, pageSize: HISTORY_PAGE_SIZE }
      );

      res.setHeader('Cache-Control', 'no-store');
      return res.json(historyReport);
    } catch (error) {
      if (error?.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('My Performance resolved history error:', error);
      return res.status(500).json({ error: 'Failed to load resolved ticket history.' });
    }
  });

  return router;
}

export default createMyPerformanceRouter();
