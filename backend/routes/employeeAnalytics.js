import express from 'express';
import { getPool } from '../config/db.js';
import { requireAdmin } from '../middleware/verifyToken.js';
import {
  buildEmployeeAnalytics,
  parseEmployeeAnalyticsPeriod,
} from '../modules/analytics/employeeAnalyticsService.js';

const router = express.Router();

router.get('/', requireAdmin, async (req, res) => {
  try {
    const range = parseEmployeeAnalyticsPeriod(req.query || {});
    const pool = getPool();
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
        `SELECT t.id, t.status, t.createdAt,
                t.assignedToId, t.assignedEmployeeId
         FROM tickets AS t
         WHERE t.createdAt >= ? AND t.createdAt < ?
         ORDER BY t.createdAt ASC, t.id ASC`,
        [range.startAt, range.endAt]
      ),
      pool.execute(
        `SELECT DISTINCT LEFT(t.createdAt, 4) AS year
         FROM tickets AS t
         WHERE t.createdAt >= ? AND t.createdAt < ?
         ORDER BY year DESC`,
        [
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

export default router;
