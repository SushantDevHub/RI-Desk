import assert from 'node:assert/strict';
import test from 'node:test';

import { buildMyPerformanceReport } from './myPerformanceService.js';
import { parseEmployeeAnalyticsPeriod } from './employeeAnalyticsService.js';

test('builds personal performance metrics and trends from the supplied employee tickets', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'monthly', year: '2025', month: '2' },
    new Date('2025-02-15T12:00:00.000Z')
  );
  const tickets = [
    {
      id: 'A-1', subject: 'Open ticket', status: 'open', priority: 'high',
      assignedToId: 7, createdAt: '2025-02-02T00:00:00.000Z', updatedAt: '2025-02-03T00:00:00.000Z',
    },
    {
      id: 'A-2', subject: 'In progress', status: 'in-progress', priority: 'medium',
      assignedEmployeeId: 7, createdAt: '2025-02-03T00:00:00.000Z',
    },
    {
      id: 'A-3', subject: 'Resolved quickly', status: 'resolved', priority: 'low',
      assignedToId: 7, resolvedById: 7, createdAt: '2025-02-04T00:00:00.000Z',
      resolvedAt: '2025-02-04T12:00:00.000Z', updatedAt: '2025-02-04T12:00:00.000Z',
    },
    {
      id: 'A-4', subject: 'Resolved late', status: 'resolved', priority: 'high',
      assignedToId: 7, resolvedById: 7, createdAt: '2025-02-01T00:00:00.000Z',
      resolvedAt: '2025-02-02T01:00:00.000Z', updatedAt: '2025-02-02T01:00:00.000Z',
    },
    {
      id: 'B-1', subject: 'Other employee', status: 'resolved', priority: 'high',
      assignedToId: 8, resolvedById: 8, createdAt: '2025-02-05T00:00:00.000Z',
      resolvedAt: '2025-02-05T01:00:00.000Z',
    },
  ];

  const report = buildMyPerformanceReport(7, tickets, tickets, range, 2);

  assert.deepEqual(report.summary, {
    totalAssigned: 4,
    open: 1,
    inProgress: 1,
    resolved: 2,
    resolvedByMe: 2,
    resolutionRate: 50,
    averageResolutionHours: 18.5,
    slaAchievement: 50,
    slaMet: 1,
    slaEligible: 2,
  });
  assert.deepEqual(report.priorityDistribution, [
    { priority: 'high', totalTickets: 2 },
    { priority: 'medium', totalTickets: 1 },
    { priority: 'low', totalTickets: 1 },
  ]);
  assert.equal(report.dailyResolutionTrend[3].totalTickets, 1);
  assert.equal(report.monthlyResolutionTrend[1].totalTickets, 2);
  assert.equal(report.recentActivity.some((ticket) => ticket.id === 'B-1'), false);
});

test('empty periods return zero percentages and no average resolution time', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'yearly', year: '2025' },
    new Date('2025-02-15T12:00:00.000Z')
  );
  const report = buildMyPerformanceReport(7, [], [], range, 2);

  assert.equal(report.summary.totalAssigned, 0);
  assert.equal(report.summary.resolutionRate, 0);
  assert.equal(report.summary.slaAchievement, 0);
  assert.equal(report.summary.averageResolutionHours, null);
  assert.equal(report.dailyResolutionTrend.length, 28);
  assert.equal(report.monthlyResolutionTrend.length, 12);
});

test('weekly performance uses ISO week boundaries for assigned and resolved tickets', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'weekly', year: '2025', week: '2' },
    new Date('2025-02-15T12:00:00.000Z')
  );
  const tickets = [
    {
      id: 'W-1', status: 'open', priority: 'high', assignedToId: 7,
      createdAt: '2025-01-06T00:00:00.000Z',
    },
    {
      id: 'W-2', status: 'resolved', priority: 'low', assignedToId: 7, resolvedById: 7,
      createdAt: '2025-01-07T00:00:00.000Z', resolvedAt: '2025-01-12T12:00:00.000Z',
    },
    {
      id: 'W-3', status: 'open', priority: 'medium', assignedToId: 7,
      createdAt: '2025-01-13T00:00:00.000Z',
    },
    {
      id: 'W-4', status: 'resolved', priority: 'medium', assignedToId: 8, resolvedById: 7,
      createdAt: '2025-01-01T00:00:00.000Z', resolvedAt: '2025-01-12T18:00:00.000Z',
    },
  ];

  const report = buildMyPerformanceReport(7, tickets, tickets, range, 1);

  assert.equal(range.startAt, '2025-01-06T00:00:00.000Z');
  assert.equal(range.endAt, '2025-01-13T00:00:00.000Z');
  assert.equal(report.summary.totalAssigned, 2);
  assert.equal(report.summary.open, 1);
  assert.equal(report.summary.resolved, 1);
  assert.equal(report.summary.resolvedByMe, 2);
  assert.deepEqual(
    report.weeklyResolutionTrend.map(({ day, totalTickets }) => [day, totalTickets]),
    [
      ['Mon', 0],
      ['Tue', 0],
      ['Wed', 0],
      ['Thu', 0],
      ['Fri', 0],
      ['Sat', 0],
      ['Sun', 1],
    ]
  );
});

test('monthly trend includes resolved assigned tickets even when another employee resolved them', () => {
  const range = parseEmployeeAnalyticsPeriod(
    { period: 'monthly', year: '2025', month: '2' },
    new Date('2025-02-15T12:00:00.000Z')
  );
  const tickets = [
    {
      id: 'R-1', status: 'resolved', assignedToId: 7, resolvedById: 7,
      createdAt: '2025-01-30T00:00:00.000Z', resolvedAt: '2025-02-04T00:00:00.000Z',
    },
    {
      id: 'R-2', status: 'resolved', assignedToId: 7, resolvedById: 8,
      createdAt: '2025-02-03T00:00:00.000Z', resolvedAt: '2025-02-05T00:00:00.000Z',
    },
  ];

  const report = buildMyPerformanceReport(7, tickets, tickets, range, 2);

  assert.equal(report.summary.resolved, 2);
  assert.equal(report.monthlyResolutionTrend[1].totalTickets, 2);
});
