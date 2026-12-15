import express from 'express';
import { getPool } from '../config/db.js';
import { authenticate } from '../middleware/verifyToken.js';
import { parseEmployeeAnalyticsPeriod } from '../modules/analytics/employeeAnalyticsService.js';
import {
  buildMyPerformanceReport,
  getMyPerformanceYearRange,
} from '../modules/analytics/myPerformanceService.js';

const router = express.Router();

router.get('/', authenticate, async (req, res) => {
  try {
    if (req.user?.role !== 'employee') {
      return res.status(403).json({ error: 'Employee access required.' });
    }

    const employeeId = String(req.user.id ?? '').trim();
    if (!/^\d+$/.test(employeeId) || Number(employeeId) < 1) {
      return res.status(403).json({ error: 'A valid employee account is required.' });
    }

    const range = parseEmployeeAnalyticsPeriod(req.query || {});
    const trendMonth = Number(req.query.month ?? new Date().getUTCMonth() + 1);
    if (!Number.isInteger(trendMonth) || trendMonth < 1 || trendMonth > 12) {
      return res.status(400).json({ error: 'Month must be between 1 and 12.' });
    }

    const pool = getPool();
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
             AND status = 'resolved' AND resolvedAt >= ? AND resolvedAt < ?)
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
           AND status = 'resolved'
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

export default router;
