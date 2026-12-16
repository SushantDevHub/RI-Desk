import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import { createEmployeeAnalyticsRouter } from '../../routes/employeeAnalytics.js';
import { getAllUsers } from '../../utils/userStore.js';

test('GET /api/employee-analytics?period=weekly uses resolvedAt and returns weekly wave data', async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_employee_analytics_route';
  }
  const users = await getAllUsers();
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  assert.ok(admin, 'Requires an active admin account');
  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const capturedQueries = [];
  const fakePool = {
    async execute(sql, params) {
      capturedQueries.push({ sql, params });
      if (sql.includes('FROM users')) {
        return [[
          { id: 2, name: 'Test1', designation: 'Support', status: 'active' },
          { id: 4, name: 'Devop Web', designation: 'Support', status: 'active' },
        ]];
      }
      if (sql.includes('FROM tickets AS t') && !sql.includes('ticketYear')) {
        return [[
          {
            id: 'TKT-1003',
            status: 'resolved',
            createdAt: '2026-12-11T09:11:18.422Z',
            resolvedAt: '2026-12-15T10:03:52.464Z',
            assignedToId: 4,
            assignedEmployeeId: null,
          },
          {
            id: 'TKT-1005',
            status: 'resolved',
            createdAt: '2026-12-11T09:52:07.880Z',
            resolvedAt: '2026-12-16T06:38:38.488Z',
            assignedToId: 2,
            assignedEmployeeId: 2,
          },
        ]];
      }
      return [[{ year: '2026' }]];
    },
  };

  const app = express();
  app.use('/api/employee-analytics', createEmployeeAnalyticsRouter({ getDbPool: () => fakePool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = server.address().port;
    const res = await fetch(
      `http://127.0.0.1:${port}/api/employee-analytics?period=weekly&year=2026&week=51`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.period, 'weekly');
    assert.equal(body.week, 51);
    assert.deepEqual(
      body.weeklyWaveChart.map(({ day, totalTickets }) => [day, totalTickets]),
      [
        ['Mon', 0],
        ['Tue', 1],
        ['Wed', 1],
        ['Thu', 0],
        ['Fri', 0],
        ['Sat', 0],
        ['Sun', 0],
      ]
    );
    assert.equal(body.leaderboard.length, 2);
    assert.ok(
      capturedQueries.some((q) => q.sql.includes('t.resolvedAt >= ? AND t.resolvedAt < ?')),
      'SQL query must filter resolved tickets strictly on t.resolvedAt'
    );
    assert.equal(
      capturedQueries.some((q) => q.sql.includes('COALESCE(')),
      false,
      'SQL query must not fall back to createdAt or updatedAt for resolved timestamps'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/employee-analytics/employees/:employeeId/tickets returns paginated period-filtered resolved history with summary and chart', async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_employee_analytics_route';
  }
  const users = await getAllUsers();
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  assert.ok(admin, 'Requires an active admin account');
  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const sampleTicket = {
    id: 'TKT-1005',
    subject: 'Recharge callback pending',
    status: 'resolved',
    priority: 'medium',
    companyName: 'Acme Infotech',
    client: 'Rahul Sharma',
    customer: 'Rahul Sharma',
    createdAt: '2026-12-11T09:52:07.880Z',
    resolvedAt: '2026-12-16T06:38:38.488Z',
    updatedAt: '2026-12-16T06:38:38.488Z',
    assignedToId: 2,
    assignedEmployeeId: 2,
  };

  const capturedQueries = [];
  const fakePool = {
    async execute(sql, params) {
      capturedQueries.push({ sql, params });
      if (sql.includes('FROM users') && sql.includes('WHERE id = ?')) {
        if (Number(params[0]) === 999) return [[]];
        return [[{ id: 2, name: 'Test1', designation: 'Support', status: 'active' }]];
      }
      if (sql.includes('FROM tickets AS t')) {
        return [[sampleTicket]];
      }
      return [[]];
    },
  };

  const app = express();
  app.use('/api/employee-analytics', createEmployeeAnalyticsRouter({ getDbPool: () => fakePool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = server.address().port;

    const badIdRes = await fetch(
      `http://127.0.0.1:${port}/api/employee-analytics/employees/abc/tickets`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(badIdRes.status, 400);

    const notFoundRes = await fetch(
      `http://127.0.0.1:${port}/api/employee-analytics/employees/999/tickets`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(notFoundRes.status, 404);

    const res = await fetch(
      `http://127.0.0.1:${port}/api/employee-analytics/employees/2/tickets?period=monthly&year=2026&month=12&page=1`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.employee.name, 'Test1');
    assert.equal(body.period, 'monthly');
    assert.equal(body.summary.totalResolvedTickets, 1);
    assert.equal(body.summary.resolvedTickets, 1);
    assert.equal(body.page, 1);
    assert.equal(body.tickets.length, 1);
    assert.equal(body.tickets[0].id, 'TKT-1005');
    assert.equal(body.tickets[0].clientName, 'Rahul Sharma');
    assert.equal(body.tickets[0].companyName, 'Acme Infotech');
    assert.equal(body.tickets[0].status, 'resolved');

    const historyQuery = capturedQueries.find((q) => q.sql.includes('OFFSET '));
    assert.ok(historyQuery.sql.includes("LOWER(TRIM(t.status)) = 'resolved'"));
    assert.ok(historyQuery.sql.includes('t.resolvedAt >= ?'));
    assert.ok(historyQuery.sql.includes('t.resolvedAt < ?'));
    assert.equal(historyQuery.sql.includes('COALESCE('), false);
    assert.ok(historyQuery.sql.includes('LIMIT 51 OFFSET 0'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Employee analytics and history routes enforce identical weekly, monthly, and yearly resolvedAt ranges without lifetime leaks', async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_employee_analytics_route';
  }
  const users = await getAllUsers();
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  assert.ok(admin, 'Requires an active admin account');
  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const ticketRows = [
    {
      id: 'TKT-NOV',
      subject: 'November ticket',
      status: 'resolved',
      priority: 'low',
      companyName: 'Alpha Co',
      client: 'Neha',
      customer: 'Neha',
      createdAt: '2026-11-10T09:00:00.000Z',
      resolvedAt: '2026-11-12T09:00:00.000Z',
      updatedAt: '2026-12-16T09:00:00.000Z',
      assignedToId: 2,
      assignedEmployeeId: 2,
    },
    {
      id: 'TKT-W50',
      subject: 'Week 50 ticket',
      status: 'resolved',
      priority: 'medium',
      companyName: 'Beta Co',
      client: 'Aman',
      customer: 'Aman',
      createdAt: '2026-12-10T09:00:00.000Z',
      resolvedAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
      assignedToId: 2,
      assignedEmployeeId: 2,
    },
    {
      id: 'TKT-W51',
      subject: 'Week 51 ticket',
      status: 'resolved',
      priority: 'high',
      companyName: 'Gamma Co',
      client: 'Priya',
      customer: 'Priya',
      createdAt: '2026-12-15T09:00:00.000Z',
      resolvedAt: '2026-12-16T11:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
      assignedToId: 2,
      assignedEmployeeId: 2,
    },
  ];

  const filterByRange = (startAt, endAt, includeCreated) =>
    ticketRows.filter((row) => {
      const resolvedHit =
        row.resolvedAt >= startAt && row.resolvedAt < endAt && row.status === 'resolved';
      const createdHit = includeCreated && row.createdAt >= startAt && row.createdAt < endAt;
      return resolvedHit || createdHit;
    });

  const fakePool = {
    async execute(sql, params) {
      if (sql.includes('FROM users') && sql.includes('WHERE role =')) {
        return [[{ id: 2, name: 'Test1', designation: 'Support', status: 'active' }]];
      }
      if (sql.includes('FROM users') && sql.includes('WHERE id = ?')) {
        return [[{ id: 2, name: 'Test1', designation: 'Support', status: 'active' }]];
      }
      if (sql.includes('ticketYear')) {
        return [[{ year: '2026' }]];
      }
      if (sql.includes('FROM tickets AS t') && sql.includes('OFFSET ')) {
        const [, , startAt, endAt] = params;
        return [
          filterByRange(startAt, endAt, false).sort((a, b) =>
            b.resolvedAt.localeCompare(a.resolvedAt)
          ),
        ];
      }
      if (sql.includes('FROM tickets AS t') && sql.includes('assignedToId = ?')) {
        const [, , startAt, endAt] = params;
        return [filterByRange(startAt, endAt, true)];
      }
      if (sql.includes('FROM tickets AS t')) {
        const [startAt, endAt] = params;
        return [filterByRange(startAt, endAt, true)];
      }
      return [[]];
    },
  };

  const app = express();
  app.use('/api/employee-analytics', createEmployeeAnalyticsRouter({ getDbPool: () => fakePool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = server.address().port;
    const checks = [
      { query: 'period=weekly&year=2026&week=51', expectedIds: ['TKT-W51'] },
      { query: 'period=monthly&year=2026&month=12', expectedIds: ['TKT-W51', 'TKT-W50'] },
      { query: 'period=yearly&year=2026', expectedIds: ['TKT-W51', 'TKT-W50', 'TKT-NOV'] },
    ];

    for (const { query, expectedIds } of checks) {
      const [overviewRes, historyRes] = await Promise.all([
        fetch(`http://127.0.0.1:${port}/api/employee-analytics?${query}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
        fetch(`http://127.0.0.1:${port}/api/employee-analytics/employees/2/tickets?${query}&page=1`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
      ]);

      assert.equal(overviewRes.status, 200);
      assert.equal(historyRes.status, 200);
      const overviewBody = await overviewRes.json();
      const historyBody = await historyRes.json();

      assert.equal(overviewBody.employees[0].resolvedAssignedTickets, expectedIds.length);
      assert.equal(historyBody.summary.totalResolvedTickets, expectedIds.length);
      assert.equal(historyBody.summary.resolvedTickets, expectedIds.length);
      assert.deepEqual(
        historyBody.tickets.map((t) => t.id),
        expectedIds
      );
    }

    const badPeriodRes = await fetch(
      `http://127.0.0.1:${port}/api/employee-analytics/employees/2/tickets?period=weekly&year=2021&week=53`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(badPeriodRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
