import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildEmployeeAnalytics,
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

test('employee report separates assigned workload from tickets solved by resolver', () => {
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
        resolvedById: 20,
      },
      {
        id: 'T-4',
        status: 'resolved',
        createdAt: '2024-01-30T10:00:00.000Z',
        resolvedAt: '2024-02-06T10:00:00.000Z',
        resolvedById: 10,
      },
      {
        id: 'T-5',
        status: 'resolved',
        createdAt: '2024-02-07T10:00:00.000Z',
        resolvedAt: '2024-02-08T10:00:00.000Z',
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
      solved: avery.solvedTickets,
    },
    {
      status: 'active',
      assigned: 3,
      open: 1,
      inProgress: 1,
      resolvedAssigned: 1,
      solved: 1,
    }
  );
  assert.equal(blair.status, 'inactive');
  assert.equal(blair.solvedTickets, 1);
  assert.deepEqual(report.monthlyBarChart, [
    { employeeKey: '10', name: 'Avery', totalTickets: 1 },
    { employeeKey: '20', name: 'Blair', totalTickets: 1 },
  ]);
  assert.equal(report.yearlyLineChart.series[0].data[1], 1);
});

test('weekly chart counts tickets resolved by employees on UTC weekdays', () => {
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
        resolvedAt: '2024-01-01T10:00:00.000Z',
        resolvedById: '7',
      },
      {
        id: 'T-2',
        status: 'resolved',
        resolvedAt: '2024-01-07T10:00:00.000Z',
        resolvedById: '7',
      },
      {
        id: 'T-3',
        status: 'resolved',
        resolvedAt: '2024-01-08T00:00:00.000Z',
        resolvedById: '7',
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
  assert.equal(report.employees[0].solvedTickets, 2);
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
