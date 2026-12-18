import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildEmployeeAnalytics,
  buildEmployeeHistoryReport,
  parseEmployeeAnalyticsPeriod,
} from './employeeAnalyticsService.js';

test('monthly, yearly, and weekly periods produce bounded ISO ranges', () => {
  assert.deepEqual(
    parseEmployeeAnalyticsPeriod(
      { period: 'monthly', year: '2024', month: '2' },
      new Date('2024-06-15T12:00:00.000Z')
    ),
    {
      period: 'monthly',
      year: 2024,
      month: 2,
      week: null,
      startAt: '2024-02-01T00:00:00.000Z',
      endAt: '2024-03-01T00:00:00.000Z',
    }
  );
  assert.deepEqual(
    parseEmployeeAnalyticsPeriod(
      { period: 'yearly', year: '2024' },
      new Date('2024-06-15T12:00:00.000Z')
    ),
    {
      period: 'yearly',
      year: 2024,
      month: null,
      week: null,
      startAt: '2024-01-01T00:00:00.000Z',
      endAt: '2025-01-01T00:00:00.000Z',
    }
  );
  assert.deepEqual(
    parseEmployeeAnalyticsPeriod(
      { period: 'weekly', year: '2024', week: '1' },
      new Date('2024-06-15T12:00:00.000Z')
    ),
    {
      period: 'weekly',
      year: 2024,
      month: null,
      week: 1,
      startAt: '2024-01-01T00:00:00.000Z',
      endAt: '2024-01-08T00:00:00.000Z',
    }
  );
  assert.equal(
    parseEmployeeAnalyticsPeriod(
      { period: 'weekly', year: '2020', week: '53' },
      new Date('2024-06-15T12:00:00.000Z')
    ).startAt,
    '2020-12-28T00:00:00.000Z'
  );
});

test('employee report tracks assigned workload and resolved tickets without solvedTickets metric', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'monthly', year: '2024', month: '2' },
    new Date('2024-06-15T12:00:00.000Z')
  );
  const report = buildEmployeeAnalytics(
    [
      { id: 10, name: 'Avery', designation: 'Support', status: 'active' },
      { id: 20, name: 'Blair', designation: 'Lead', status: 'inactive' },
    ],
    [
      {
        id: 'T-1',
        status: 'open',
        createdAt: '2024-02-02T10:00:00.000Z',
        assignedToId: 10,
      },
      {
        id: 'T-2',
        status: 'in-progress',
        createdAt: '2024-02-03T10:00:00.000Z',
        assignedEmployeeId: 10,
      },
      {
        id: 'T-3',
        status: 'resolved',
        createdAt: '2024-02-04T10:00:00.000Z',
        resolvedAt: '2024-02-05T10:00:00.000Z',
        assignedToId: 10,
      },
      {
        id: 'T-4',
        status: 'resolved',
        createdAt: '2024-01-30T10:00:00.000Z',
        resolvedAt: '2024-01-31T10:00:00.000Z',
        assignedToId: 10,
      },
      {
        id: 'T-5',
        status: 'resolved',
        createdAt: '2024-02-07T10:00:00.000Z',
        resolvedAt: '2024-02-08T10:00:00.000Z',
        assignedToId: 20,
      },
      {
        id: 'T-6',
        status: 'resolved',
        createdAt: '2024-02-09T10:00:00.000Z',
        resolvedAt: '2024-03-01T10:00:00.000Z',
        updatedAt: '2024-02-15T10:00:00.000Z',
        assignedToId: 20,
      },
    ],
    range
  );

  const avery = report.employees.find((employee) => employee.id === '10');
  const blair = report.employees.find((employee) => employee.id === '20');
  assert.deepEqual(
    {
      status: avery.status,
      assigned: avery.totalAssignedTickets,
      open: avery.openTickets,
      inProgress: avery.inProgressTickets,
      resolvedAssigned: avery.resolvedAssignedTickets,
    },
    {
      status: 'active',
      assigned: 3,
      open: 1,
      inProgress: 1,
      resolvedAssigned: 1,
    }
  );
  assert.equal('solvedTickets' in avery, false);
  assert.equal('monthlySolvedCounts' in avery, false);
  assert.equal(blair.status, 'inactive');
  assert.equal(blair.resolvedAssignedTickets, 1);
  assert.deepEqual(report.monthlyBarChart, [
    { employeeKey: '10', name: 'Avery', totalTickets: 1 },
    { employeeKey: '20', name: 'Blair', totalTickets: 1 },
  ]);
  assert.equal(report.yearlyLineChart.series[0].data[1], 1);
});

test('weekly chart counts assigned resolved tickets on UTC weekdays', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'weekly', year: '2024', week: '1' },
    new Date('2024-06-15T12:00:00.000Z')
  );
  const report = buildEmployeeAnalytics(
    [{ id: '7', name: 'Casey', status: 'active' }],
    [
      {
        id: 'T-1',
        status: 'resolved',
        createdAt: '2024-01-01T10:00:00.000Z',
        resolvedAt: '2024-01-01T15:00:00.000Z',
        assignedToId: '7',
      },
      {
        id: 'T-2',
        status: 'resolved',
        createdAt: '2024-01-07T10:00:00.000Z',
        resolvedAt: '2024-01-07T16:00:00.000Z',
        assignedToId: '7',
      },
      {
        id: 'T-3',
        status: 'resolved',
        createdAt: '2024-01-03T00:00:00.000Z',
        resolvedAt: '2024-01-08T00:00:00.000Z',
        assignedToId: '7',
      },
    ],
    range
  );

  assert.deepEqual(
    report.weeklyWaveChart.map(({ day, totalTickets }) => [day, totalTickets]),
    [
      ['Mon', 1],
      ['Tue', 0],
      ['Wed', 0],
      ['Thu', 0],
      ['Fri', 0],
      ['Sat', 0],
      ['Sun', 1],
    ]
  );
  assert.equal(report.employees[0].resolvedAssignedTickets, 2);
});

test('weekly report counts tickets resolved during the selected week even if created earlier, and parses YYYY-Www queries', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'weekly', week: '2026-W51' },
    new Date('2026-12-16T10:00:00.000Z')
  );
  assert.equal(range.year, 2026);
  assert.equal(range.week, 51);
  assert.equal(range.startAt, '2026-12-14T00:00:00.000Z');
  assert.equal(range.endAt, '2026-12-21T00:00:00.000Z');

  const report = buildEmployeeAnalytics(
    [
      { id: 2, name: 'Test1', status: 'active' },
      { id: 4, name: 'Devop Web', status: 'active' },
    ],
    [
      {
        id: 'TKT-1003',
        status: 'resolved',
        createdAt: '2026-12-11T09:11:18.422Z',
        resolvedAt: '2026-12-15T10:03:52.464Z',
        assignedToId: 4,
      },
      {
        id: 'TKT-1005',
        status: 'resolved',
        createdAt: '2026-12-11T09:52:07.880Z',
        resolvedAt: '2026-12-16T06:38:38.488Z',
        assignedToId: 2,
      },
    ],
    range
  );

  assert.deepEqual(
    report.weeklyWaveChart.map(({ day, totalTickets }) => [day, totalTickets]),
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
  assert.equal(report.leaderboard[0].totalTickets, 1);
  assert.equal(report.leaderboard[1].totalTickets, 1);
});

test('period validation rejects malformed or unsupported filters', () => {
  const now = new Date('2024-06-15T12:00:00.000Z');
  assert.throws(
    () => parseEmployeeAnalyticsPeriod({ period: 'monthly', year: '2024', month: '13' }, now),
    { statusCode: 400 }
  );
  assert.throws(
    () => parseEmployeeAnalyticsPeriod({ period: 'yearly', year: 'not-a-year' }, now),
    { statusCode: 400 }
  );
  assert.throws(
    () => parseEmployeeAnalyticsPeriod({ period: 'weekly', year: '2021', week: '53' }, now),
    { statusCode: 400 }
  );
});

test('buildEmployeeHistoryReport filters summary, stats, charts, and tickets strictly by resolvedAt in active period', () => {
  const employee = { id: 2, name: 'Test1', designation: 'Support', status: 'active' };
  const allTickets = [
    {
      id: 'TKT-W50',
      subject: 'Resolved last week',
      status: 'resolved',
      priority: 'low',
      client: 'Client A',
      createdAt: '2026-12-10T09:00:00.000Z',
      resolvedAt: '2026-12-11T10:00:00.000Z',
      updatedAt: '2026-12-16T08:00:00.000Z',
      assignedToId: 2,
    },
    {
      id: 'TKT-W51',
      subject: 'Resolved in selected week',
      status: 'resolved',
      priority: 'high',
      client: 'Client B',
      createdAt: '2026-12-16T06:00:00.000Z',
      resolvedAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
      assignedToId: 2,
    },
    {
      id: 'TKT-CREATED-W51-RESOLVED-LATER',
      subject: 'Created in W51 but resolved in Nov previously / next week',
      status: 'resolved',
      priority: 'medium',
      client: 'Client C',
      createdAt: '2026-12-15T09:00:00.000Z',
      resolvedAt: '2026-12-22T09:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
      assignedToId: 2,
    },
    {
      id: 'TKT-NOV',
      subject: 'Resolved in November',
      status: 'resolved',
      priority: 'medium',
      client: 'Client D',
      createdAt: '2026-11-10T09:00:00.000Z',
      resolvedAt: '2026-11-11T09:00:00.000Z',
      assignedToId: 2,
    },
  ];

  const weeklyRange = parseEmployeeAnalyticsPeriod(
    { period: 'weekly', year: '2026', week: '51' },
    new Date('2026-12-16T12:00:00.000Z')
  );
  const weeklyHistory = buildEmployeeHistoryReport(employee, allTickets, allTickets, weeklyRange, {
    page: 1,
    pageSize: 50,
  });
  const weeklyAnalytics = buildEmployeeAnalytics([employee], allTickets, weeklyRange);

  assert.equal(weeklyHistory.summary.totalResolvedTickets, 1);
  assert.equal(weeklyHistory.summary.resolvedTickets, 1);
  assert.equal(weeklyHistory.summary.totalResolvedTickets, weeklyAnalytics.employees[0].resolvedAssignedTickets);
  assert.equal(weeklyHistory.tickets.length, 1);
  assert.equal(weeklyHistory.tickets[0].id, 'TKT-W51');
  assert.deepEqual(weeklyHistory.summary.priorityBreakdown, { high: 1, medium: 0, low: 0 });
  assert.equal(weeklyHistory.summary.avgResolutionHours, 4);
  assert.equal(
    weeklyHistory.chart.reduce((sum, entry) => sum + entry.totalTickets, 0),
    1
  );

  const monthlyRange = parseEmployeeAnalyticsPeriod(
    { period: 'monthly', year: '2026', month: '12' },
    new Date('2026-12-16T12:00:00.000Z')
  );
  const monthlyHistory = buildEmployeeHistoryReport(employee, allTickets, allTickets, monthlyRange);
  assert.equal(monthlyHistory.summary.totalResolvedTickets, 3);
  assert.equal(monthlyHistory.tickets.length, 3);
  assert.equal(
    monthlyHistory.tickets.some((ticket) => ticket.id === 'TKT-NOV'),
    false
  );

  const yearlyRange = parseEmployeeAnalyticsPeriod(
    { period: 'yearly', year: '2026' },
    new Date('2026-12-16T12:00:00.000Z')
  );
  const yearlyHistory = buildEmployeeHistoryReport(employee, allTickets, allTickets, yearlyRange, {
    page: 1,
    pageSize: 3,
  });
  assert.equal(yearlyHistory.summary.totalResolvedTickets, 4);
  assert.equal(yearlyHistory.totalItems, 4);
  assert.equal(yearlyHistory.totalPages, 2);
  assert.equal(yearlyHistory.hasMore, true);
  assert.equal(yearlyHistory.chart.length, 12);
  assert.equal(yearlyHistory.chart[10].totalTickets, 1);
  assert.equal(yearlyHistory.chart[11].totalTickets, 3);
});

test('employee analytics leaderboard excludes zero-resolved employees and falls back to unique assignedTo name', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'weekly', year: '2026', week: '51' },
    new Date('2026-12-18T12:00:00.000Z')
  );
  const report = buildEmployeeAnalytics(
    [
      { id: 2, name: 'Test1', designation: 'Support', status: 'active' },
      { id: 4, name: 'Devop Web', designation: 'Support', status: 'inactive' },
      { id: 5, name: 'raju', designation: 'Support', status: 'active' },
    ],
    [
      {
        id: 'TKT-1005',
        status: 'resolved',
        createdAt: '2026-12-11T09:52:07.880Z',
        resolvedAt: '2026-12-16T06:38:38.488Z',
        assignedToId: 2,
      },
      {
        id: 'TKT-LEGACY',
        status: 'resolved',
        createdAt: '2026-12-15T09:00:00.000Z',
        resolvedAt: '2026-12-15T12:00:00.000Z',
        assignedTo: 'raju',
      },
    ],
    range
  );

  assert.deepEqual(
    report.leaderboard.map((e) => ({ id: e.employeeKey, total: e.totalTickets })),
    [
      { id: '5', total: 1 },
      { id: '2', total: 1 },
    ]
  );
  assert.equal(report.employees.length, 3);
});
