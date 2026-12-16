import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import { createMyPerformanceRouter } from '../../routes/myPerformance.js';
import { getAllUsers } from '../../utils/userStore.js';

test('My Performance and employee resolved history routes enforce self-scoping and matching weekly/monthly/yearly filters', async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_my_performance_route';
  }
  const users = await getAllUsers();
  const employee = users.find((u) => u.role === 'employee' && u.status !== 'inactive');
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  assert.ok(employee, 'Requires an active employee account');
  assert.ok(admin, 'Requires an active admin account');

  const employeeToken = jwt.sign({ id: employee.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const employeeId = Number(employee.id);
  const ticketRows = [
    {
      id: 'TKT-NOV',
      subject: 'November resolution',
      status: 'resolved',
      priority: 'low',
      companyName: 'Alpha Co',
      client: 'Neha',
      customer: 'Neha',
      createdAt: '2026-11-10T09:00:00.000Z',
      resolvedAt: '2026-11-12T09:00:00.000Z',
      updatedAt: '2026-12-16T09:00:00.000Z',
      resolvedById: employeeId,
      assignedToId: employeeId,
      assignedEmployeeId: employeeId,
    },
    {
      id: 'TKT-W50',
      subject: 'Week 50 resolution',
      status: 'resolved',
      priority: 'medium',
      companyName: 'Beta Co',
      client: 'Aman',
      customer: 'Aman',
      createdAt: '2026-12-10T09:00:00.000Z',
      resolvedAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
      resolvedById: employeeId,
      assignedToId: employeeId,
      assignedEmployeeId: employeeId,
    },
    {
      id: 'TKT-W51',
      subject: 'Week 51 resolution',
      status: 'resolved',
      priority: 'high',
      companyName: 'Gamma Co',
      client: 'Priya',
      customer: 'Priya',
      createdAt: '2026-12-15T09:00:00.000Z',
      resolvedAt: '2026-12-16T11:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
      resolvedById: employeeId,
      assignedToId: employeeId,
      assignedEmployeeId: employeeId,
    },
    {
      id: 'TKT-OTHER-EMP',
      subject: 'Other employee resolution',
      status: 'resolved',
      priority: 'high',
      companyName: 'Other Co',
      client: 'Vikram',
      customer: 'Vikram',
      createdAt: '2026-12-16T08:00:00.000Z',
      resolvedAt: '2026-12-16T11:30:00.000Z',
      updatedAt: '2026-12-16T11:30:00.000Z',
      resolvedById: employeeId + 999,
      assignedToId: employeeId + 999,
      assignedEmployeeId: employeeId + 999,
    },
  ];

  const capturedQueries = [];
  const fakePool = {
    async execute(sql, params) {
      capturedQueries.push({ sql, params });
      if (sql.includes('AS employee_years')) {
        return [[{ ticketYear: '2026' }]];
      }
      if (sql.includes('FROM tickets AS t') && sql.includes('OFFSET ')) {
        const [empA, empB, startAt, endAt] = params;
        const rows = ticketRows
          .filter(
            (row) =>
              (row.assignedToId === Number(empA) || row.assignedEmployeeId === Number(empB)) &&
              row.status === 'resolved' &&
              row.resolvedAt >= startAt &&
              row.resolvedAt < endAt
          )
          .sort((a, b) => b.resolvedAt.localeCompare(a.resolvedAt));
        return [rows];
      }
      if (sql.includes('FROM tickets AS t')) {
        const [empA, empB, cStart, cEnd, rStart, rEnd] = params;
        const rows = ticketRows.filter(
          (row) =>
            (row.assignedToId === Number(empA) || row.assignedEmployeeId === Number(empB)) &&
            ((row.createdAt >= cStart && row.createdAt < cEnd) ||
              (row.status === 'resolved' && row.resolvedAt >= rStart && row.resolvedAt < rEnd))
        );
        return [rows];
      }
      if (sql.includes('FROM tickets') && sql.includes('resolvedById = ?')) {
        const [empA, empB, cStart, cEnd, empC, empD, rStart, rEnd] = params;
        const rows = ticketRows.filter(
          (row) =>
            (row.assignedToId === Number(empA) || row.assignedEmployeeId === Number(empB)) &&
            ((row.createdAt >= cStart && row.createdAt < cEnd) ||
              (row.status === 'resolved' && row.resolvedAt >= rStart && row.resolvedAt < rEnd))
        );
        void empC;
        void empD;
        return [rows];
      }
      if (sql.includes('FROM tickets')) {
        const [empA, empB, startAt, endAt] = params;
        return [
          ticketRows.filter(
            (row) =>
              (row.assignedToId === Number(empA) || row.assignedEmployeeId === Number(empB)) &&
              row.status === 'resolved' &&
              row.resolvedAt >= startAt &&
              row.resolvedAt < endAt
          ),
        ];
      }
      return [[]];
    },
  };

  const app = express();
  app.use('/api/my-performance', createMyPerformanceRouter({ getDbPool: () => fakePool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = server.address().port;

    const adminForbiddenRes = await fetch(
      `http://127.0.0.1:${port}/api/my-performance/tickets?period=weekly&year=2026&week=51`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(adminForbiddenRes.status, 403);

    const checks = [
      { query: 'period=weekly&year=2026&week=51', expectedIds: ['TKT-W51'] },
      { query: 'period=monthly&year=2026&month=12', expectedIds: ['TKT-W51', 'TKT-W50'] },
      { query: 'period=yearly&year=2026', expectedIds: ['TKT-W51', 'TKT-W50', 'TKT-NOV'] },
    ];

    for (const { query, expectedIds } of checks) {
      const [overviewRes, historyRes] = await Promise.all([
        fetch(`http://127.0.0.1:${port}/api/my-performance?${query}`, {
          headers: { Authorization: `Bearer ${employeeToken}` },
        }),
        fetch(`http://127.0.0.1:${port}/api/my-performance/tickets?${query}&page=1`, {
          headers: { Authorization: `Bearer ${employeeToken}` },
        }),
      ]);

      assert.equal(overviewRes.status, 200);
      assert.equal(historyRes.status, 200);
      const overviewBody = await overviewRes.json();
      const historyBody = await historyRes.json();

      assert.equal(overviewBody.summary.resolved, expectedIds.length);
      assert.equal(historyBody.summary.totalResolvedTickets, expectedIds.length);
      assert.equal(historyBody.summary.resolvedTickets, expectedIds.length);
      assert.deepEqual(
        historyBody.tickets.map((t) => t.id),
        expectedIds
      );
    }

    const badWeekRes = await fetch(
      `http://127.0.0.1:${port}/api/my-performance/tickets?period=weekly&year=2021&week=53`,
      { headers: { Authorization: `Bearer ${employeeToken}` } }
    );
    assert.equal(badWeekRes.status, 400);
    assert.ok(
      capturedQueries.some((q) => q.sql.includes('t.resolvedAt >= ?') && q.sql.includes('LIMIT 51 OFFSET 0'))
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
