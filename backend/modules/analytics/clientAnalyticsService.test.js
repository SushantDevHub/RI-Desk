import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildClientAnalytics,
  buildClientHistoryReport,
  buildTicketVisibilityFilter,
  parseClientAnalyticsPeriod,
} from './clientAnalyticsService.js';

test('monthly and yearly periods produce bounded ISO query ranges', () => {
  assert.deepEqual(
    parseClientAnalyticsPeriod({ period: 'monthly', month: '2024-02' }),
    {
      period: 'monthly',
      month: '2024-02',
      year: 2024,
      monthsCovered: 1,
      startAt: '2024-02-01T00:00:00.000Z',
      endAt: '2024-03-01T00:00:00.000Z',
    }
  );
  assert.deepEqual(
    parseClientAnalyticsPeriod({ period: 'yearly', year: '2024' }),
    {
      period: 'yearly',
      year: 2024,
      monthsCovered: 12,
      startAt: '2024-01-01T00:00:00.000Z',
      endAt: '2025-01-01T00:00:00.000Z',
    }
  );
});

test('weekly periods use ISO Monday-to-Monday ranges and daily ticket counts', () => {
  const range = parseClientAnalyticsPeriod({ period: 'weekly', week: '2024-W01' });
  assert.deepEqual(range, {
    period: 'weekly',
    week: '2024-W01',
    year: 2024,
    monthsCovered: 1,
    startAt: '2024-01-01T00:00:00.000Z',
    endAt: '2024-01-08T00:00:00.000Z',
  });

  const report = buildClientAnalytics(
    [],
    [
      {
        id: 'T-1',
        client: 'Acme',
        clientMobile: '15551230001',
        status: 'open',
        createdAt: '2024-01-01T10:00:00.000Z',
      },
      {
        id: 'T-2',
        client: 'Acme',
        clientMobile: '15551230001',
        status: 'resolved',
        createdAt: '2024-01-03T10:00:00.000Z',
      },
      {
        id: 'T-3',
        client: 'Acme',
        clientMobile: '15551230001',
        status: 'open',
        createdAt: '2024-01-07T10:00:00.000Z',
      },
    ],
    range
  );

  assert.deepEqual(
    report.weeklyWaveChart.map(({ day, totalTickets }) => [day, totalTickets]),
    [
      ['Mon', 1],
      ['Tue', 0],
      ['Wed', 1],
      ['Thu', 0],
      ['Fri', 0],
      ['Sat', 0],
      ['Sun', 1],
    ]
  );
  assert.equal(report.leaderboard[0].totalTickets, 3);
});

test('period validation rejects malformed or unsupported filters', () => {
  assert.throws(
    () => parseClientAnalyticsPeriod({ period: 'monthly', month: '2024-13' }),
    { statusCode: 400 }
  );
  assert.throws(
    () => parseClientAnalyticsPeriod({ period: 'yearly', year: 'not-a-year' }),
    { statusCode: 400 }
  );
  assert.throws(
    () => parseClientAnalyticsPeriod({ period: 'weekly', week: '2021-W53' }),
    { statusCode: 400 }
  );
});

test('employee visibility is parameterized and matches existing unassigned access', () => {
  const visibility = buildTicketVisibilityFilter({ id: 42, role: 'employee' });

  assert.equal(visibility.params.length, 3);
  assert.deepEqual(visibility.params, ['42', '42', '42']);
  assert.match(visibility.clause, /createdById = \?/);
  assert.match(visibility.clause, /assignedToId = \?/);
  assert.match(visibility.clause, /assignedEmployeeId = \?/);
  assert.match(visibility.clause, /LOWER\(TRIM\(t\.assignedTo\)\) = 'unassigned'/);
});

test('admin visibility includes all tickets and rejects unsupported roles', () => {
  assert.deepEqual(buildTicketVisibilityFilter({ role: 'admin' }), {
    clause: '1 = 1',
    params: [],
  });
  assert.throws(
    () => buildTicketVisibilityFilter({ id: 42, role: 'client' }),
    { statusCode: 403 }
  );
});

test('client analytics groups ticket aliases and computes status and yearly chart totals', () => {
  const report = buildClientAnalytics(
    [
      {
        id: 'CLI-1',
        name: 'Acme Support',
        companyName: 'Acme Ltd',
        mobileNumber: '+1 (555) 123-0001',
        email: 'SUPPORT@ACME.TEST',
      },
    ],
    [
      {
        id: 'T-1',
        client: 'Acme Support',
        clientMobile: '15551230001',
        status: 'open',
        createdAt: '2024-01-05T10:00:00.000Z',
      },
      {
        id: 'T-2',
        customer: 'Acme Support',
        customerEmail: 'support@acme.test',
        status: 'resolved',
        createdAt: '2024-02-10T10:00:00.000Z',
      },
      {
        id: 'T-3',
        client: 'Beta',
        clientMobile: '15551230002',
        status: 'in-progress',
        createdAt: '2024-04-15T10:00:00.000Z',
      },
      {
        id: 'T-4',
        status: 'open',
        createdAt: '2024-04-16T10:00:00.000Z',
      },
    ],
    { period: 'yearly', year: 2024, monthsCovered: 12 }
  );

  assert.deepEqual(
    report.clients.map(({ name, totalTickets, openTickets, resolvedTickets, averageTicketsPerMonth }) => ({
      name,
      totalTickets,
      openTickets,
      resolvedTickets,
      averageTicketsPerMonth,
    })),
    [
      {
        name: 'Acme Support',
        totalTickets: 2,
        openTickets: 1,
        resolvedTickets: 1,
        averageTicketsPerMonth: 0.17,
      },
      {
        name: 'Beta',
        totalTickets: 1,
        openTickets: 1,
        resolvedTickets: 0,
        averageTicketsPerMonth: 0.08,
      },
    ]
  );
  assert.equal(report.yearlyLineChart.series[0].values[0], 1);
  assert.equal(report.yearlyLineChart.series[0].values[1], 1);
  assert.equal(report.yearlyLineChart.series[1].values[3], 1);
});

test('deleted clients are excluded from client analytics even when historical tickets exist', () => {
  const report = buildClientAnalytics(
    [
      {
        id: 'CLI-2',
        name: 'Active Client',
        companyName: 'Active Co',
        mobileNumber: '9876500002',
      },
    ],
    [
      {
        id: 'T-DEL-1',
        client: 'Deleted Client',
        clientMobile: '9876500001',
        status: 'open',
        createdAt: '2024-05-05T10:00:00.000Z',
      },
      {
        id: 'T-ACT-1',
        client: 'Active Client',
        clientMobile: '9876500002',
        status: 'resolved',
        createdAt: '2024-05-06T10:00:00.000Z',
      },
    ],
    { period: 'monthly', month: '2024-05', year: 2024, monthsCovered: 1 },
    {
      'mobile:9876500001': '2024-06-01T00:00:00.000Z',
      'ticket:T-DEL-1': '2024-06-01T00:00:00.000Z',
    }
  );

  assert.deepEqual(
    report.clients.map((c) => c.name),
    ['Active Client']
  );
  assert.deepEqual(
    report.leaderboard.map((c) => c.name),
    ['Active Client']
  );
  assert.equal(report.clients[0].status, 'active');
});

test('client analytics normalizes status strictly to active or inactive', () => {
  const report = buildClientAnalytics(
    [
      { id: 'CLI-1', name: 'One', mobileNumber: '9876511111', status: 'active' },
      { id: 'CLI-2', name: 'Two', mobileNumber: '9876522222', status: 'suspended' },
      { id: 'CLI-3', name: 'Three', mobileNumber: '9876533333', status: 'inactive' },
    ],
    [
      { id: 'T-1', clientMobile: '9876511111', status: 'open', createdAt: '2024-05-01T10:00:00.000Z' },
      { id: 'T-2', clientMobile: '9876522222', status: 'open', createdAt: '2024-05-02T10:00:00.000Z' },
      { id: 'T-3', clientMobile: '9876533333', status: 'open', createdAt: '2024-05-03T10:00:00.000Z' },
    ],
    { period: 'monthly', month: '2024-05', year: 2024, monthsCovered: 1 }
  );

  const byName = new Map(report.clients.map((c) => [c.name, c.status]));
  assert.equal(byName.get('One'), 'active');
  assert.equal(byName.get('Two'), 'inactive');
  assert.equal(byName.get('Three'), 'inactive');
});

test('buildClientHistoryReport scopes summary and tickets strictly to the active weekly, monthly, and yearly range', () => {
  const clientTickets = [
    {
      id: 'TKT-NOV',
      subject: 'November issue',
      client: 'Acme Ltd',
      clientMobile: '9876543210',
      status: 'open',
      priority: 'low',
      createdAt: '2026-11-10T09:00:00.000Z',
      updatedAt: '2026-12-16T09:00:00.000Z',
    },
    {
      id: 'TKT-W50',
      subject: 'Week 50 issue',
      client: 'Acme Ltd',
      clientMobile: '9876543210',
      status: 'resolved',
      priority: 'medium',
      createdAt: '2026-12-11T09:00:00.000Z',
      resolvedAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
    },
    {
      id: 'TKT-W51',
      subject: 'Week 51 issue',
      client: 'Acme Ltd',
      clientMobile: '9876543210',
      status: 'resolved',
      priority: 'high',
      createdAt: '2026-12-16T08:00:00.000Z',
      resolvedAt: '2026-12-16T12:00:00.000Z',
      updatedAt: '2026-12-16T12:00:00.000Z',
    },
  ];

  const weeklyRange = parseClientAnalyticsPeriod({ period: 'weekly', week: '2026-W51' });
  const weeklyHistory = buildClientHistoryReport(clientTickets, clientTickets, weeklyRange);
  const weeklyOverview = buildClientAnalytics(
    [],
    clientTickets.filter(
      (t) => t.createdAt >= weeklyRange.startAt && t.createdAt < weeklyRange.endAt
    ),
    weeklyRange
  );

  assert.equal(weeklyHistory.summary.totalTickets, 1);
  assert.equal(weeklyHistory.summary.resolvedTickets, 1);
  assert.equal(weeklyHistory.summary.openTickets, 0);
  assert.equal(weeklyHistory.summary.totalTickets, weeklyOverview.clients[0].totalTickets);
  assert.deepEqual(weeklyHistory.tickets.map((t) => t.id), ['TKT-W51']);
  assert.deepEqual(weeklyHistory.summary.priorityBreakdown, { high: 1, medium: 0, low: 0 });
  assert.equal('chart' in weeklyHistory, false);

  const monthlyRange = parseClientAnalyticsPeriod({ period: 'monthly', month: '2026-12' });
  const monthlyHistory = buildClientHistoryReport(clientTickets, clientTickets, monthlyRange);
  assert.equal(monthlyHistory.summary.totalTickets, 2);
  assert.deepEqual(monthlyHistory.tickets.map((t) => t.id), ['TKT-W50', 'TKT-W51']);

  const yearlyRange = parseClientAnalyticsPeriod({ period: 'yearly', year: '2026' });
  const yearlyHistory = buildClientHistoryReport(clientTickets, clientTickets, yearlyRange, {
    page: 1,
    pageSize: 2,
  });
  assert.equal(yearlyHistory.summary.totalTickets, 3);
  assert.equal(yearlyHistory.totalItems, 3);
  assert.equal(yearlyHistory.totalPages, 2);
  assert.equal(yearlyHistory.hasMore, true);
});

test('buildClientAnalytics prioritizes clientId and clientCode and avoids misattributing shared mobile numbers', () => {
  const range = parseClientAnalyticsPeriod({ period: 'monthly', month: '2026-12' });
  const report = buildClientAnalytics(
    [
      {
        id: 'CLI-1004',
        clientCode: 'CL289',
        name: 'Devop Web',
        companyName: 'Devop Web.in',
        mobileNumber: '6207232311',
        email: 'webdevop005@gmail.com',
        status: 'inactive',
      },
      {
        id: 'CLI-1008',
        clientCode: 'CL285',
        name: 'rakesh Kumar',
        companyName: 'allpay.in',
        mobileNumber: '6207232311',
        email: 'webdevop005@gmail.com',
        status: 'active',
      },
    ],
    [
      {
        id: 'TKT-1019',
        clientId: 'CLI-1008',
        clientCode: 'CL285',
        client: 'rakesh Kumar',
        companyName: 'allpay.in',
        clientMobile: '6207232311',
        clientEmail: 'webdevop005@gmail.com',
        status: 'open',
        createdAt: '2026-12-17T10:05:40.462Z',
      },
      {
        id: 'TKT-1018',
        client: 'test2',
        companyName: 'companytest.in',
        clientMobile: '6207232311',
        clientEmail: 'test2@gmail.com',
        status: 'open',
        createdAt: '2026-12-17T06:42:35.063Z',
      },
      {
        id: 'TKT-1005',
        client: 'Devop Web',
        clientMobile: '6207232311',
        clientEmail: 'webdevop005@gmail.com',
        status: 'resolved',
        createdAt: '2026-12-11T09:52:07.880Z',
      },
    ],
    range
  );

  const byKey = new Map(report.clients.map((c) => [c.clientKey, c]));
  assert.equal(byKey.get('client:CLI-1008')?.totalTickets, 1);
  assert.equal(byKey.get('client:CLI-1008')?.clientCode, 'CL285');
  assert.equal(byKey.get('client:CLI-1004')?.totalTickets, 1);
  assert.equal(byKey.get('client:CLI-1004')?.clientCode, 'CL289');
  assert.equal(byKey.get('ticket:TKT-1018')?.totalTickets, 1);
});
