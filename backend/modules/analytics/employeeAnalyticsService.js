const DAY_MS = 24 * 60 * 60 * 1000;

function getIsoWeekStart(year, week) {
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  const mondayOffset = (januaryFourth.getUTCDay() + 6) % 7;
  const firstMonday = new Date(januaryFourth.getTime() - mondayOffset * DAY_MS);
  return new Date(firstMonday.getTime() + (week - 1) * 7 * DAY_MS);
}

function getIsoWeekCount(year) {
  const firstWeek = getIsoWeekStart(year, 1);
  const nextYearFirstWeek = getIsoWeekStart(year + 1, 1);
  return Math.round((nextYearFirstWeek - firstWeek) / (7 * DAY_MS));
}

function getRange(period, year, month, week) {
  if (period === 'weekly') {
    const start = getIsoWeekStart(year, week);
    const end = new Date(start.getTime() + 7 * DAY_MS);
    return {
      period,
      year,
      week,
      month: null,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    };
  }

  if (period === 'yearly') {
    return {
      period,
      year,
      month: null,
      week: null,
      startAt: new Date(Date.UTC(year, 0, 1)).toISOString(),
      endAt: new Date(Date.UTC(year + 1, 0, 1)).toISOString(),
    };
  }

  return {
    period: 'monthly',
    year,
    month,
    week: null,
    startAt: new Date(Date.UTC(year, month - 1, 1)).toISOString(),
    endAt: new Date(Date.UTC(year, month, 1)).toISOString(),
  };
}

export function parseEmployeeAnalyticsPeriod(query = {}, now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const period = String(query.period || 'monthly').toLowerCase();
  if (!['weekly', 'monthly', 'yearly'].includes(period)) {
    throw Object.assign(new Error('Period must be weekly, monthly, or yearly.'), { statusCode: 400 });
  }

  const yearValue = String(query.year ?? currentYear);
  if (!/^\d{4}$/.test(yearValue)) {
    throw Object.assign(new Error('Year must be a four-digit year.'), { statusCode: 400 });
  }
  const year = Number(yearValue);
  if (year < 1900 || year > currentYear) {
    throw Object.assign(new Error('Year is outside the supported range.'), { statusCode: 400 });
  }

  if (period === 'yearly') return getRange(period, year, null, null);

  if (period === 'weekly') {
    const weekValue = String(query.week ?? '1');
    if (!/^\d{1,2}$/.test(weekValue)) {
      throw Object.assign(new Error('Week must be a positive integer.'), { statusCode: 400 });
    }
    const week = Number(weekValue);
    if (week < 1 || week > getIsoWeekCount(year)) {
      throw Object.assign(new Error('Week is outside the supported range.'), { statusCode: 400 });
    }
    return getRange(period, year, null, week);
  }

  const monthValue = String(query.month ?? String(now.getUTCMonth() + 1));
  if (!/^\d{1,2}$/.test(monthValue)) {
    throw Object.assign(new Error('Month must be a positive integer.'), { statusCode: 400 });
  }
  const month = Number(monthValue);
  if (month < 1 || month > 12) {
    throw Object.assign(new Error('Month must be between 1 and 12.'), { statusCode: 400 });
  }
  return getRange(period, year, month, null);
}

function isDateInRange(value, range) {
  const timestamp = Date.parse(value || '');
  return (
    Number.isFinite(timestamp) &&
    timestamp >= Date.parse(range.startAt) &&
    timestamp < Date.parse(range.endAt)
  );
}

function normalizeEmployee(employee) {
  return {
    employeeKey: String(employee.id),
    id: String(employee.id),
    name: String(employee.name || 'Unnamed employee'),
    designation: String(employee.designation || ''),
    status: String(employee.status || 'active').toLowerCase(),
    totalAssignedTickets: 0,
    openTickets: 0,
    inProgressTickets: 0,
    resolvedAssignedTickets: 0,
    solvedTickets: 0,
    monthlySolvedCounts: Array(12).fill(0),
  };
}

export function buildEmployeeAnalytics(employeeRows = [], ticketRows = [], range) {
  const employeeMap = new Map(
    employeeRows.map((employee) => {
      const normalized = normalizeEmployee(employee);
      return [normalized.employeeKey, normalized];
    })
  );
  const weeklySolvedCounts = Array.from({ length: 7 }, (_, index) => ({
    day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index],
    totalTickets: 0,
  }));

  for (const ticket of ticketRows) {
    const createdInPeriod = isDateInRange(ticket.createdAt, range);
    const assignedToId = String(ticket.assignedToId || ticket.assignedEmployeeId || '');
    const assignedEmployee = employeeMap.get(assignedToId);
    const status = String(ticket.status || '').toLowerCase();

    if (createdInPeriod && assignedEmployee) {
      assignedEmployee.totalAssignedTickets += 1;
      if (status === 'open') assignedEmployee.openTickets += 1;
      if (status === 'in-progress') assignedEmployee.inProgressTickets += 1;
      if (status === 'resolved') assignedEmployee.resolvedAssignedTickets += 1;
    }

    const resolvedAt = ticket.resolvedAt || ticket.updatedAt;
    const resolvedBy = employeeMap.get(String(ticket.resolvedById || ''));
    if (status !== 'resolved' || !resolvedBy || !isDateInRange(resolvedAt, range)) {
      continue;
    }

    resolvedBy.solvedTickets += 1;
    const resolvedDate = new Date(resolvedAt);
    resolvedBy.monthlySolvedCounts[resolvedDate.getUTCMonth()] += 1;
    if (range.period === 'weekly') {
      const dayIndex = (resolvedDate.getUTCDay() + 6) % 7;
      weeklySolvedCounts[dayIndex].totalTickets += 1;
    }
  }

  const employees = [...employeeMap.values()].sort(
    (a, b) =>
      b.solvedTickets - a.solvedTickets ||
      b.totalAssignedTickets - a.totalAssignedTickets ||
      a.name.localeCompare(b.name)
  );
  const leaderboard = employees.slice(0, 10).map((employee) => ({
    employeeKey: employee.employeeKey,
    name: employee.name,
    designation: employee.designation,
    status: employee.status,
    totalTickets: employee.solvedTickets,
    totalAssignedTickets: employee.totalAssignedTickets,
  }));
  const solvedEmployees = employees.filter((employee) => employee.solvedTickets > 0);

  return {
    period: range.period,
    year: range.year,
    month: range.month,
    week: range.week,
    startAt: range.startAt,
    endAt: range.endAt,
    employees,
    leaderboard,
    monthlyBarChart: solvedEmployees.slice(0, 10).map((employee) => ({
      employeeKey: employee.employeeKey,
      name: employee.name,
      totalTickets: employee.solvedTickets,
    })),
    yearlyLineChart: {
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      series: solvedEmployees.slice(0, 10).map((employee) => ({
        employeeKey: employee.employeeKey,
        name: employee.name,
        data: employee.monthlySolvedCounts,
      })),
    },
    weeklyWaveChart: weeklySolvedCounts,
  };
}
