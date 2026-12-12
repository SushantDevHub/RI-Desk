import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildClientAnalytics,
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
