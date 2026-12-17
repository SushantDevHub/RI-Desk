import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import { createClientAnalyticsRouter } from '../../routes/clientAnalytics.js';

let server = null;
let baseUrl = '';
const recordedQueries = [];

const sampleTickets = [
  {
    id: 'TKT-NOV',
    subject: 'November webhook alert',
    status: 'open',
    priority: 'low',
    client: 'Acme Payments',
    customer: 'Acme Payments',
    clientMobile: '+91 98765-43210',
    customerMobile: '',
    clientEmail: 'acme@example.com',
    customerEmail: '',
    email: 'acme@example.com',
    createdAt: '2026-11-10T10:00:00.000Z',
    updatedAt: '2026-12-16T08:00:00.000Z',
    createdById: 1,
    assignedToId: 2,
    assignedEmployeeId: 2,
    assignedTo: 'Test1',
  },
  {
    id: 'TKT-1013',
    subject: 'API webhook timeout',
    status: 'resolved',
    priority: 'high',
    client: 'Acme Payments',
    customer: 'Acme Payments',
    clientMobile: '+91 98765-43210',
    customerMobile: '',
    clientEmail: 'acme@example.com',
    customerEmail: '',
    email: 'acme@example.com',
    createdAt: '2026-12-11T10:43:49.885Z',
    resolvedAt: '2026-12-15T11:32:03.601Z',
    updatedAt: '2026-12-15T11:32:03.601Z',
    createdById: 1,
    assignedToId: 2,
    assignedEmployeeId: 2,
    assignedTo: 'Test1',
  },
  {
    id: 'TKT-W51',
    subject: 'Week 51 settlement query',
    status: 'in-progress',
    priority: 'medium',
    client: 'Acme Payments',
    customer: 'Acme Payments',
    clientMobile: '+91 98765-43210',
    customerMobile: '',
    clientEmail: 'acme@example.com',
    customerEmail: '',
    email: 'acme@example.com',
    createdAt: '2026-12-16T09:15:00.000Z',
    updatedAt: '2026-12-16T09:30:00.000Z',
    createdById: 1,
    assignedToId: 2,
    assignedEmployeeId: 2,
    assignedTo: 'Test1',
  },
];

const mockPool = {
  async execute(sql, params = []) {
    recordedQueries.push({ sql, params });
    if (sql.includes('FROM clients')) {
      return [[]];
    }
    if (sql.includes('FROM tickets AS t') && sql.includes('WHERE t.id = ?')) {
      return [[sampleTickets[1]]];
    }
    if (sql.includes('FROM tickets AS t') && sql.includes('LEFT(t.createdAt, 4)')) {
      return [[{ year: '2026' }]];
    }
    if (sql.includes('FROM tickets AS t')) {
      const startAt = params[params.length - 2];
      const endAt = params[params.length - 1];
      const filtered = sampleTickets
        .filter((t) => t.createdAt >= startAt && t.createdAt < endAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return [filtered];
    }
    return [[]];
  },
  async query(sql) {
    if (sql.includes('deleted_client_sync_keys')) {
      return [[]];
    }
    return [[]];
  },
};

before(async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_client_analytics';
  }
  const app = express();
  app.use(
    '/api/client-analytics',
    createClientAnalyticsRouter({
      getDbPool: () => mockPool,
      loadDeletedSyncKeys: async () => ({}),
    })
  );
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/client-analytics/clients/:clientKey/tickets paginates history safely with LIMIT/OFFSET', async () => {
  const adminToken = jwt.sign({ id: 1 }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  recordedQueries.length = 0;
  const resPage1 = await fetch(
    `${baseUrl}/api/client-analytics/clients/${encodeURIComponent('ticket:TKT-1013')}/tickets?period=monthly&month=2026-12&page=1`,
    { headers: { Authorization: `Bearer ${adminToken}` } }
  );
  const dataPage1 = await resPage1.json();
  assert.equal(resPage1.status, 200);
  assert.equal(dataPage1.page, 1);
  assert.equal(dataPage1.period, 'monthly');
  assert.equal(dataPage1.summary.totalTickets, 2);
  assert.equal(dataPage1.tickets.length, 2);
  assert.deepEqual(
    dataPage1.tickets.map((t) => t.id),
    ['TKT-W51', 'TKT-1013']
  );
  const historyQuery1 = recordedQueries.find((q) => q.sql.includes('OFFSET '));
  assert.ok(historyQuery1.sql.includes('t.createdAt >= ?'), historyQuery1.sql);
  assert.ok(historyQuery1.sql.includes('t.createdAt < ?'), historyQuery1.sql);
  assert.ok(historyQuery1.sql.includes('LIMIT 51 OFFSET 0'), historyQuery1.sql);

  recordedQueries.length = 0;
  const resPage2 = await fetch(
    `${baseUrl}/api/client-analytics/clients/${encodeURIComponent('ticket:TKT-1013')}/tickets?period=monthly&month=2026-12&page=2`,
    { headers: { Authorization: `Bearer ${adminToken}` } }
  );
  const dataPage2 = await resPage2.json();
  assert.equal(resPage2.status, 200);
  assert.equal(dataPage2.page, 2);
  const historyQuery2 = recordedQueries.find((q) => q.sql.includes('OFFSET '));
  assert.ok(historyQuery2.sql.includes('LIMIT 51 OFFSET 50'), historyQuery2.sql);
});

test('Client analytics overview and client history preserve weekly, monthly, and yearly filters consistently', async () => {
  const adminToken = jwt.sign({ id: 1 }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const checks = [
    { query: 'period=weekly&week=2026-W51', expectedIds: ['TKT-W51'] },
    { query: 'period=monthly&month=2026-12', expectedIds: ['TKT-W51', 'TKT-1013'] },
    { query: 'period=yearly&year=2026', expectedIds: ['TKT-W51', 'TKT-1013', 'TKT-NOV'] },
  ];

  for (const { query, expectedIds } of checks) {
    const [overviewRes, historyRes] = await Promise.all([
      fetch(`${baseUrl}/api/client-analytics/clients?${query}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      fetch(
        `${baseUrl}/api/client-analytics/clients/${encodeURIComponent('ticket:TKT-1013')}/tickets?${query}&page=1`,
        { headers: { Authorization: `Bearer ${adminToken}` } }
      ),
    ]);

    assert.equal(overviewRes.status, 200);
    assert.equal(historyRes.status, 200);
    const overviewBody = await overviewRes.json();
    const historyBody = await historyRes.json();

    assert.equal(overviewBody.clients[0].totalTickets, expectedIds.length);
    assert.equal(historyBody.summary.totalTickets, expectedIds.length);
    assert.deepEqual(
      historyBody.tickets.map((t) => t.id),
      expectedIds
    );
  }

  const badPeriodRes = await fetch(
    `${baseUrl}/api/client-analytics/clients/${encodeURIComponent('ticket:TKT-1013')}/tickets?period=weekly&week=2021-W53`,
    { headers: { Authorization: `Bearer ${adminToken}` } }
  );
  assert.equal(badPeriodRes.status, 400);
});
