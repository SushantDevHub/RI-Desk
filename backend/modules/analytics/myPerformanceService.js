const PRIORITIES = ['high', 'medium', 'low'];
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toTimestampMs(value) {
  if (!value) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function isInRange(value, range) {
  const timestamp = toTimestampMs(value);
  return Number.isFinite(timestamp) &&
    timestamp >= Date.parse(range.startAt) &&
    timestamp < Date.parse(range.endAt);
}

function isAssignedTo(ticket, employeeId) {
  const id = String(employeeId);
  return String(ticket.assignedToId ?? '') === id ||
    String(ticket.assignedEmployeeId ?? '') === id;
}

function durationInHours(ticket) {
  const start = toTimestampMs(ticket.createdAt);
  const end = toTimestampMs(ticket.resolvedAt);
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? (end - start) / (60 * 60 * 1000)
    : null;
}

function isResolvedStatus(status) {
  return String(status || '').trim().toLowerCase() === 'resolved';
}

export function buildMyPerformanceReport(
  employeeId,
  ticketRows = [],
  trendRows = [],
  range,
  trendMonth = range.month
) {
  const assignedTickets = ticketRows.filter(
    (ticket) => isAssignedTo(ticket, employeeId) && isInRange(ticket.createdAt, range)
  );
  const resolvedAssignedTickets = ticketRows.filter(
    (ticket) =>
      isAssignedTo(ticket, employeeId) &&
      isResolvedStatus(ticket.status) &&
      isInRange(ticket.resolvedAt, range)
  );
  const resolvedByMe = ticketRows.filter(
    (ticket) => String(ticket.resolvedById ?? '') === String(employeeId) &&
      isInRange(ticket.resolvedAt, range)
  );
  const durations = resolvedByMe
    .map(durationInHours)
    .filter((hours) => hours !== null);
  const slaMet = durations.filter((hours) => hours <= 24).length;
  const dailyCounts = Array.from({ length: new Date(Date.UTC(range.year, trendMonth, 0)).getUTCDate() }, (_, index) => ({
    day: index + 1,
    totalTickets: 0,
  }));
  const monthlyCounts = MONTH_LABELS.map((month, index) => ({
    month,
    totalTickets: 0,
    monthIndex: index + 1,
  }));
  const weeklyCounts = WEEKDAY_LABELS.map((day) => ({
    day,
    totalTickets: 0,
  }));

  if (range.period === 'weekly') {
    for (const ticket of resolvedAssignedTickets) {
      const resolvedAt = new Date(toTimestampMs(ticket.resolvedAt));
      if (Number.isNaN(resolvedAt.getTime())) continue;
      const dayIndex = (resolvedAt.getUTCDay() + 6) % 7;
      weeklyCounts[dayIndex].totalTickets += 1;
    }
  }

  for (const ticket of trendRows) {
    if (
      !isAssignedTo(ticket, employeeId) ||
      !isResolvedStatus(ticket.status)
    ) continue;
    const resolvedAt = new Date(toTimestampMs(ticket.resolvedAt));
    if (Number.isNaN(resolvedAt.getTime()) || resolvedAt.getUTCFullYear() !== range.year) continue;

    monthlyCounts[resolvedAt.getUTCMonth()].totalTickets += 1;
    if (resolvedAt.getUTCMonth() + 1 === trendMonth) {
      dailyCounts[resolvedAt.getUTCDate() - 1].totalTickets += 1;
    }
  }

  const priorityDistribution = PRIORITIES.map((priority) => ({
    priority,
    totalTickets: assignedTickets.filter(
      (ticket) => String(ticket.priority || '').toLowerCase() === priority
    ).length,
  }));

  return {
    period: range.period,
    year: range.year,
    month: range.month,
    trendMonth,
    startAt: range.startAt,
    endAt: range.endAt,
    slaTargetHours: 24,
    summary: {
      totalAssigned: assignedTickets.length,
      open: assignedTickets.filter((ticket) => String(ticket.status || '').toLowerCase() === 'open').length,
      inProgress: assignedTickets.filter((ticket) => String(ticket.status || '').toLowerCase() === 'in-progress').length,
      resolved: resolvedAssignedTickets.length,
      resolvedByMe: resolvedByMe.length,
      resolutionRate: assignedTickets.length
        ? (assignedTickets.filter((ticket) => isResolvedStatus(ticket.status)).length /
          assignedTickets.length) * 100
        : 0,
      averageResolutionHours: durations.length
        ? durations.reduce((total, hours) => total + hours, 0) / durations.length
        : null,
      slaAchievement: durations.length ? (slaMet / durations.length) * 100 : 0,
      slaMet,
      slaEligible: durations.length,
    },
    priorityDistribution,
    weeklyResolutionTrend: range.period === 'weekly' ? weeklyCounts : [],
    dailyResolutionTrend: dailyCounts,
    monthlyResolutionTrend: monthlyCounts,
    recentActivity: [...ticketRows]
      .filter((ticket) =>
        (isAssignedTo(ticket, employeeId) && isInRange(ticket.createdAt, range)) ||
        (isAssignedTo(ticket, employeeId) &&
          isResolvedStatus(ticket.status) &&
          isInRange(ticket.resolvedAt, range)) ||
        (String(ticket.resolvedById ?? '') === String(employeeId) && isInRange(ticket.resolvedAt, range))
      )
      .sort((a, b) => Date.parse(b.updatedAt || b.resolvedAt || b.createdAt || 0) -
        Date.parse(a.updatedAt || a.resolvedAt || a.createdAt || 0))
      .slice(0, 8)
      .map((ticket) => ({
        id: String(ticket.id),
        subject: String(ticket.subject || 'Untitled ticket'),
        status: String(ticket.status || 'open'),
        priority: String(ticket.priority || 'medium'),
        updatedAt: ticket.updatedAt || ticket.resolvedAt || ticket.createdAt || null,
      })),
  };
}

export function getMyPerformanceYearRange(year) {
  return {
    startAt: new Date(Date.UTC(year, 0, 1)).toISOString(),
    endAt: new Date(Date.UTC(year + 1, 0, 1)).toISOString(),
  };
}

