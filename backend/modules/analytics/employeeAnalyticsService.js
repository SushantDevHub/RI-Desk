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

function getIsoWeekNumber(value = new Date()) {
  const thursday = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  );
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.ceil((((thursday.getTime() - yearStart) / DAY_MS) + 1) / 7);
}

function getIsoWeekYear(value = new Date()) {
  const thursday = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  );
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  return thursday.getUTCFullYear();
}

export function parseEmployeeAnalyticsPeriod(query = {}, now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const period = String(query.period || 'monthly').trim().toLowerCase();
  if (!['weekly', 'monthly', 'yearly'].includes(period)) {
    throw Object.assign(new Error('Period must be weekly, monthly, or yearly.'), { statusCode: 400 });
  }

  if (period === 'weekly') {
    const rawWeekParam = query.week !== undefined && query.week !== null ? String(query.week).trim() : '';
    const isoWeekParam = /^(\d{4})-W(\d{1,2})$/i.exec(rawWeekParam);
    const yearValue = isoWeekParam
      ? isoWeekParam[1]
      : String(query.year ?? getIsoWeekYear(now)).trim();
    if (!/^\d{4}$/.test(yearValue)) {
      throw Object.assign(new Error('Year must be a four-digit year.'), { statusCode: 400 });
    }
    const year = Number(yearValue);
    if (year < 1900 || year > currentYear + 1) {
      throw Object.assign(new Error('Year is outside the supported range.'), { statusCode: 400 });
    }

    const weekValue = isoWeekParam
      ? isoWeekParam[2]
      : rawWeekParam || String(getIsoWeekNumber(now));
    if (!/^\d{1,2}$/.test(weekValue)) {
      throw Object.assign(new Error('Week must be a positive integer.'), { statusCode: 400 });
    }
    const week = Number(weekValue);
    if (week < 1 || week > getIsoWeekCount(year)) {
      throw Object.assign(new Error('Week is outside the supported range.'), { statusCode: 400 });
    }
    return getRange(period, year, null, week);
  }

  const yearValue = String(query.year ?? currentYear).trim();
  if (!/^\d{4}$/.test(yearValue)) {
    throw Object.assign(new Error('Year must be a four-digit year.'), { statusCode: 400 });
  }
  const year = Number(yearValue);
  if (year < 1900 || year > currentYear) {
    throw Object.assign(new Error('Year is outside the supported range.'), { statusCode: 400 });
  }

  if (period === 'yearly') return getRange(period, year, null, null);

  const monthValue = String(query.month ?? String(now.getUTCMonth() + 1)).trim();
  if (!/^\d{1,2}$/.test(monthValue)) {
    throw Object.assign(new Error('Month must be a positive integer.'), { statusCode: 400 });
  }
  const month = Number(monthValue);
  if (month < 1 || month > 12) {
    throw Object.assign(new Error('Month must be between 1 and 12.'), { statusCode: 400 });
  }
  return getRange(period, year, month, null);
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toTimestampMs(value) {
  if (!value) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function isDateInRange(value, range) {
  const timestamp = toTimestampMs(value);
  return (
    Number.isFinite(timestamp) &&
    timestamp >= Date.parse(range.startAt) &&
    timestamp < Date.parse(range.endAt)
  );
}

function isResolvedInPeriod(ticket, range) {
  const status = String(ticket?.status || '').trim().toLowerCase();
  return status === 'resolved' && isDateInRange(ticket?.resolvedAt, range);
}

function normalizeEmployeeIdentity(employee) {
  return {
    employeeKey: String(employee.id),
    id: String(employee.id),
    name: String(employee.name || 'Unnamed employee'),
    designation: String(employee.designation || ''),
    status: String(employee.status || 'active').toLowerCase(),
  };
}

function normalizeEmployee(employee) {
  return {
    ...normalizeEmployeeIdentity(employee),
    totalAssignedTickets: 0,
    openTickets: 0,
    inProgressTickets: 0,
    resolvedAssignedTickets: 0,
  };
}

function createPeriodChartBuckets(range) {
  if (range.period === 'weekly') {
    return WEEKDAY_LABELS.map((day) => ({ label: day, totalTickets: 0 }));
  }
  if (range.period === 'yearly') {
    return MONTH_LABELS.map((month) => ({ label: month, totalTickets: 0 }));
  }
  const daysInMonth = new Date(Date.UTC(range.year, range.month || 1, 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, index) => ({
    label: String(index + 1),
    totalTickets: 0,
  }));
}

function getPeriodChartBucketIndex(resolvedDate, period) {
  if (period === 'weekly') return (resolvedDate.getUTCDay() + 6) % 7;
  if (period === 'yearly') return resolvedDate.getUTCMonth();
  return resolvedDate.getUTCDate() - 1;
}

function normalizeHistoryTicket(ticket) {
  return {
    id: String(ticket.id),
    subject: ticket.subject || '',
    clientName: String(ticket.client || ticket.customer || '').trim(),
    companyName: String(ticket.companyName || '').trim(),
    status: ticket.status || 'resolved',
    priority: ticket.priority || 'medium',
    createdAt: ticket.createdAt,
    resolvedAt: ticket.resolvedAt || null,
    updatedAt: ticket.updatedAt,
  };
}

export function buildEmployeeAnalytics(employeeRows = [], ticketRows = [], range) {
  const employeeMap = new Map(
    employeeRows.map((employee) => {
      const normalized = normalizeEmployee(employee);
      return [normalized.employeeKey, normalized];
    })
  );
  const employeeNameMatches = new Map();
  for (const employee of employeeMap.values()) {
    const cleanName = employee.name.trim().toLowerCase();
    if (!cleanName) continue;
    if (!employeeNameMatches.has(cleanName)) {
      employeeNameMatches.set(cleanName, employee);
    } else {
      // Mark ambiguous duplicate names so we only fall back when unambiguous
      employeeNameMatches.set(cleanName, null);
    }
  }
  const monthlyResolvedByEmployee = new Map(
    [...employeeMap.keys()].map((key) => [key, Array(12).fill(0)])
  );
  const weeklyResolvedCounts = WEEKDAY_LABELS.map((day) => ({
    day,
    totalTickets: 0,
  }));

  for (const ticket of ticketRows) {
    const assignedToId = String(ticket.assignedToId || ticket.assignedEmployeeId || '').trim();
    let assignedEmployee = assignedToId ? employeeMap.get(assignedToId) : null;
    if (!assignedEmployee && !assignedToId && ticket.assignedTo) {
      assignedEmployee =
        employeeNameMatches.get(String(ticket.assignedTo).trim().toLowerCase()) || null;
    }
    if (!assignedEmployee) {
      continue;
    }

    const createdInPeriod = isDateInRange(ticket.createdAt, range);
    const status = String(ticket.status || '').trim().toLowerCase();
    const resolvedInPeriod = isResolvedInPeriod(ticket, range);

    if (createdInPeriod) {
      assignedEmployee.totalAssignedTickets += 1;
      if (status === 'open') assignedEmployee.openTickets += 1;
      if (status === 'in-progress') assignedEmployee.inProgressTickets += 1;
    }

    if (resolvedInPeriod) {
      assignedEmployee.resolvedAssignedTickets += 1;
      const resolvedDate = new Date(toTimestampMs(ticket.resolvedAt));
      const monthlyBuckets = monthlyResolvedByEmployee.get(assignedEmployee.employeeKey);
      if (monthlyBuckets) {
        monthlyBuckets[resolvedDate.getUTCMonth()] += 1;
      }
      if (range.period === 'weekly') {
        const dayIndex = (resolvedDate.getUTCDay() + 6) % 7;
        weeklyResolvedCounts[dayIndex].totalTickets += 1;
      }
    }
  }

  const employees = [...employeeMap.values()].sort(
    (a, b) =>
      b.resolvedAssignedTickets - a.resolvedAssignedTickets ||
      b.totalAssignedTickets - a.totalAssignedTickets ||
      a.name.localeCompare(b.name)
  );
  const resolvedEmployees = employees.filter((employee) => employee.resolvedAssignedTickets > 0);
  const leaderboard = resolvedEmployees.slice(0, 10).map((employee) => ({
    employeeKey: employee.employeeKey,
    name: employee.name,
    designation: employee.designation,
    status: employee.status,
    totalTickets: employee.resolvedAssignedTickets,
    totalAssignedTickets: employee.totalAssignedTickets,
  }));

  return {
    period: range.period,
    year: range.year,
    month: range.month,
    week: range.week,
    startAt: range.startAt,
    endAt: range.endAt,
    employees,
    leaderboard,
    monthlyBarChart: resolvedEmployees.slice(0, 30).map((employee) => ({
      employeeKey: employee.employeeKey,
      name: employee.name,
      totalTickets: employee.resolvedAssignedTickets,
    })),
    yearlyLineChart: {
      labels: MONTH_LABELS,
      series: resolvedEmployees.slice(0, 30).map((employee) => ({
        employeeKey: employee.employeeKey,
        name: employee.name,
        data: monthlyResolvedByEmployee.get(employee.employeeKey) || Array(12).fill(0),
      })),
    },
    weeklyWaveChart: weeklyResolvedCounts,
  };
}

export function buildEmployeeHistoryReport(
  employee,
  periodTicketRows = [],
  pagedResolvedTicketRows = [],
  range,
  { page = 1, pageSize = 50 } = {}
) {
  const normalizedEmployee = normalizeEmployeeIdentity(employee);
  const priorityBreakdown = { high: 0, medium: 0, low: 0 };
  const chart = createPeriodChartBuckets(range);

  let totalAssignedTickets = 0;
  let openTickets = 0;
  let inProgressTickets = 0;
  let totalResolvedTickets = 0;
  let resolutionDurationTotalMs = 0;
  let resolutionDurationCount = 0;

  for (const ticket of periodTicketRows) {
    if (ticket.assignedToId !== undefined || ticket.assignedEmployeeId !== undefined) {
      const assignedId = String(ticket.assignedToId || ticket.assignedEmployeeId || '');
      if (assignedId !== normalizedEmployee.id) {
        continue;
      }
    }

    const status = String(ticket.status || '').trim().toLowerCase();
    if (isDateInRange(ticket.createdAt, range)) {
      totalAssignedTickets += 1;
      if (status === 'open') openTickets += 1;
      if (status === 'in-progress') inProgressTickets += 1;
    }

    if (!isResolvedInPeriod(ticket, range)) {
      continue;
    }

    totalResolvedTickets += 1;
    const priority = String(ticket.priority || 'medium').trim().toLowerCase();
    if (Object.hasOwn(priorityBreakdown, priority)) {
      priorityBreakdown[priority] += 1;
    }

    const createdMs = toTimestampMs(ticket.createdAt);
    const resolvedMs = toTimestampMs(ticket.resolvedAt);
    if (Number.isFinite(createdMs) && Number.isFinite(resolvedMs) && resolvedMs >= createdMs) {
      resolutionDurationTotalMs += resolvedMs - createdMs;
      resolutionDurationCount += 1;
    }

    const bucketIndex = getPeriodChartBucketIndex(new Date(resolvedMs), range.period);
    if (chart[bucketIndex]) {
      chart[bucketIndex].totalTickets += 1;
    }
  }

  const validPagedRows = pagedResolvedTicketRows.filter((ticket) => {
    if (ticket.assignedToId !== undefined || ticket.assignedEmployeeId !== undefined) {
      const assignedId = String(ticket.assignedToId || ticket.assignedEmployeeId || '');
      if (assignedId !== normalizedEmployee.id) {
        return false;
      }
    }
    return isResolvedInPeriod(ticket, range);
  });
  const hasMore = validPagedRows.length > pageSize;
  const tickets = validPagedRows.slice(0, pageSize).map(normalizeHistoryTicket);

  return {
    employee: normalizedEmployee,
    period: range.period,
    year: range.year,
    month: range.month,
    week: range.week,
    startAt: range.startAt,
    endAt: range.endAt,
    summary: {
      totalResolvedTickets,
      resolvedTickets: totalResolvedTickets,
      totalAssignedTickets,
      openTickets,
      inProgressTickets,
      avgResolutionHours:
        resolutionDurationCount > 0
          ? Number((resolutionDurationTotalMs / resolutionDurationCount / 3600000).toFixed(1))
          : null,
      priorityBreakdown,
    },
    chart,
    tickets,
    page,
    pageSize,
    totalItems: totalResolvedTickets,
    totalPages: Math.max(1, Math.ceil(totalResolvedTickets / pageSize)),
    hasMore,
  };
}
