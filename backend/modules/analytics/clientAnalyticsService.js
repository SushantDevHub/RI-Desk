const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getIsoWeek(value) {
  const thursday = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  );
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const weekNumber = Math.ceil(
    (((thursday.getTime() - yearStart) / 86400000) + 1) / 7
  );
  return `${thursday.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

function getIsoWeekStart(year, weekNumber) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const mondayOffset = (jan4.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(year, 0, 4 - mondayOffset + (weekNumber - 1) * 7));
}

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

export function parseClientAnalyticsPeriod(query = {}) {
  const period = String(query.period || 'monthly').trim().toLowerCase();
  const currentDate = new Date();

  if (period === 'monthly') {
    const month = String(query.month || '')
      .trim() || `${currentDate.getUTCFullYear()}-${String(currentDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
    if (!match || Number(match[1]) < 1900 || Number(match[1]) > 2100) {
      throw createValidationError('Month must use the YYYY-MM format.');
    }

    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    const start = new Date(Date.UTC(year, monthIndex, 1));
    const end = new Date(Date.UTC(year, monthIndex + 1, 1));
    return {
      period,
      month,
      year,
      monthsCovered: 1,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    };
  }

  if (period === 'weekly') {
    const week = String(query.week || getIsoWeek(currentDate)).trim().toUpperCase();
    const match = /^(\d{4})-W(\d{2})$/.exec(week);
    if (!match) {
      throw createValidationError('Week must use the YYYY-Www format.');
    }

    const year = Number(match[1]);
    const weekNumber = Number(match[2]);
    const start = getIsoWeekStart(year, weekNumber);
    if (
      year < 1900 ||
      year > 2100 ||
      weekNumber < 1 ||
      getIsoWeek(start) !== week
    ) {
      throw createValidationError('Week is outside the supported reporting range.');
    }

    return {
      period,
      week,
      year,
      monthsCovered: 1,
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 7 * 86400000).toISOString(),
    };
  }

  if (period === 'yearly') {
    const yearValue = String(query.year || currentDate.getUTCFullYear()).trim();
    if (!/^\d{4}$/.test(yearValue)) {
      throw createValidationError('Year must use the YYYY format.');
    }
    const year = Number(yearValue);
    if (year < 1900 || year > currentDate.getUTCFullYear()) {
      throw createValidationError('Year is outside the available reporting range.');
    }

    return {
      period,
      year,
      monthsCovered:
        year === currentDate.getUTCFullYear() ? currentDate.getUTCMonth() + 1 : 12,
      startAt: new Date(Date.UTC(year, 0, 1)).toISOString(),
      endAt: new Date(Date.UTC(year + 1, 0, 1)).toISOString(),
    };
  }

  throw createValidationError('Period must be weekly, monthly, or yearly.');
}

export function buildTicketVisibilityFilter(user) {
  if (user?.role === 'admin') {
    return { clause: '1 = 1', params: [] };
  }
  if (user?.role !== 'employee') {
    const error = new Error('Client analytics are available to admins and employees only.');
    error.statusCode = 403;
    throw error;
  }

  const userId = String(user.id ?? '').trim();
  if (!/^\d+$/.test(userId) || Number(userId) < 1) {
    const error = new Error('A valid employee account is required.');
    error.statusCode = 403;
    throw error;
  }

  return {
    clause: `(
      t.createdById = ?
      OR t.assignedToId = ?
      OR t.assignedEmployeeId = ?
      OR (
        COALESCE(t.assignedToId, 0) = 0
        AND COALESCE(t.assignedEmployeeId, 0) = 0
        AND (
          t.assignedTo IS NULL
          OR TRIM(t.assignedTo) = ''
          OR LOWER(TRIM(t.assignedTo)) = 'unassigned'
        )
      )
    )`,
    params: [userId, userId, userId],
  };
}

function normalizeMobile(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizeName(value) {
  return String(value || '').trim().toLowerCase();
}

function getIdentity(record, isClientRecord = false) {
  const mobile = normalizeMobile(
    isClientRecord
      ? record.mobileNumber || record.whatsappNumber
      : record.clientMobile || record.customerMobile
  );
  const email = normalizeEmail(
    isClientRecord
      ? record.email
      : record.clientEmail || record.customerEmail || record.email
  );
  const names = isClientRecord
    ? [record.name, record.companyName].map(normalizeName).filter(Boolean)
    : [record.client, record.customer, record.companyName].map(normalizeName).filter(Boolean);

  return {
    clientId: String(
      isClientRecord ? record.id || '' : record.clientId || ''
    ).trim(),
    clientCode: String(record?.clientCode || '').trim(),
    mobile,
    email,
    names: [...new Set(names)],
    displayName: String(
      isClientRecord
        ? record.name || record.companyName || ''
        : record.client || record.customer || record.companyName || ''
    ).trim(),
    displayMobile: String(
      isClientRecord
        ? record.mobileNumber || record.whatsappNumber || ''
        : record.clientMobile || record.customerMobile || ''
    ).trim(),
  };
}

function getIdentityKeys(identity) {
  return {
    mobile: identity.mobile ? `mobile:${identity.mobile}` : '',
    email: identity.email ? `email:${identity.email}` : '',
    names: identity.names.map((name) => `name:${name}`),
  };
}

function normalizeAnalyticsClientStatus(value) {
  const norm = String(value || 'active').trim().toLowerCase();
  return norm === 'active' || !norm ? 'active' : 'inactive';
}

function makeClientGroup(clientKey, identity, status = 'active') {
  return {
    clientKey,
    clientCode: identity.clientCode || '',
    name: identity.displayName || identity.email || identity.displayMobile || 'Client',
    mobile: identity.displayMobile,
    status: normalizeAnalyticsClientStatus(status),
    totalTickets: 0,
    openTickets: 0,
    resolvedTickets: 0,
    monthlyCounts: Array(12).fill(0),
  };
}

function compareClients(a, b) {
  return b.totalTickets - a.totalTickets || a.name.localeCompare(b.name);
}

function resolveMatchingClientGroup(
  identity,
  groups,
  clientByCode,
  identityCandidates,
  groupMeta
) {
  // 1. Direct relational clientId match always wins
  if (identity.clientId) {
    const direct = groups.get(`client:${identity.clientId}`);
    if (direct) return direct;
  }

  // 2. Direct Client Code match wins when clientId did not already bind elsewhere
  if (identity.clientCode) {
    const byCode = clientByCode.get(identity.clientCode.toLowerCase());
    if (byCode) return byCode;
  }

  const keys = getIdentityKeys(identity);
  const candidates = new Set();
  const addCandidates = (key) => {
    if (!key) return;
    for (const candidate of identityCandidates.get(key) || []) {
      candidates.add(candidate);
    }
  };

  if (keys.mobile) addCandidates(keys.mobile);
  if (keys.email) addCandidates(keys.email);
  if (!keys.mobile && !keys.email) {
    for (const nameKey of keys.names) addCandidates(nameKey);
  }

  if (candidates.size === 0) return null;

  const candidateList = [...candidates];
  if (candidateList.length === 1) {
    const only = candidateList[0];
    const meta = groupMeta.get(only);
    const hasNameOverlap = Boolean(
      meta && identity.names.some((name) => meta.namesSet.has(name))
    );
    const hasConflictingEmail = Boolean(
      identity.email && meta?.email && identity.email !== meta.email
    );
    if (hasConflictingEmail && !hasNameOverlap) {
      return null;
    }
    return only;
  }

  // Disambiguate when multiple clients share a mobile or email
  let bestGroup = null;
  let bestScore = -1;
  let tie = false;

  for (const candidate of candidateList) {
    const meta = groupMeta.get(candidate);
    if (!meta) continue;
    const hasNameOverlap = identity.names.some((name) => meta.namesSet.has(name));
    const hasEmailMatch = Boolean(identity.email && meta.email === identity.email);
    const hasConflictingEmail = Boolean(
      identity.email && meta.email && identity.email !== meta.email
    );
    const hasMobileMatch = Boolean(identity.mobile && meta.mobile === identity.mobile);

    if (hasConflictingEmail && !hasNameOverlap) continue;
    if (!hasNameOverlap && !hasEmailMatch && identity.names.length > 0 && meta.namesSet.size > 0) {
      continue;
    }

    let score = 0;
    if (hasNameOverlap) score += 4;
    if (hasEmailMatch) score += 2;
    if (hasMobileMatch) score += 1;

    if (score > bestScore) {
      bestScore = score;
      bestGroup = candidate;
      tie = false;
    } else if (score === bestScore) {
      tie = true;
    }
  }

  return !tie && bestScore > 0 ? bestGroup : null;
}

export function buildClientAnalytics(
  clientRows,
  ticketRows,
  range,
  deletedSyncMap = null
) {
  const groups = new Map();
  const clientByCode = new Map();
  const identityCandidates = new Map();
  const groupMeta = new Map();
  const weeklyDailyCounts = Array(7).fill(0);
  const tombstones =
    deletedSyncMap && typeof deletedSyncMap === 'object' ? deletedSyncMap : null;

  function isTicketFromDeletedClient(ticket, identity, createdAt) {
    if (!tombstones) return false;
    const candidateKeys = [`ticket:${String(ticket.id)}`];
    if (identity.mobile) candidateKeys.push(`mobile:${identity.mobile}`);
    if (identity.email) candidateKeys.push(`email:${identity.email}`);
    for (const name of identity.names) {
      candidateKeys.push(`name:${name}`);
      candidateKeys.push(`comp:${name}`);
    }
    let latestDeletedMs = 0;
    for (const key of candidateKeys) {
      if (tombstones[key]) {
        const ts = Date.parse(tombstones[key]);
        if (Number.isFinite(ts) && ts > latestDeletedMs) {
          latestDeletedMs = ts;
        }
      }
    }
    if (latestDeletedMs <= 0) return false;
    return createdAt.getTime() <= latestDeletedMs;
  }

  function registerIdentity(identity, group) {
    groupMeta.set(group, {
      mobile: identity.mobile,
      email: identity.email,
      namesSet: new Set(identity.names),
    });
    if (identity.clientCode) {
      const codeKey = identity.clientCode.toLowerCase();
      if (!clientByCode.has(codeKey)) clientByCode.set(codeKey, group);
    }
    const keys = getIdentityKeys(identity);
    for (const key of [keys.mobile, keys.email, ...keys.names]) {
      if (!key) continue;
      if (!identityCandidates.has(key)) identityCandidates.set(key, []);
      const list = identityCandidates.get(key);
      if (!list.includes(group)) list.push(group);
    }
  }

  for (const client of Array.isArray(clientRows) ? clientRows : []) {
    const identity = getIdentity(client, true);
    const group = makeClientGroup(`client:${String(client.id)}`, identity, client.status);
    groups.set(group.clientKey, group);
    registerIdentity(identity, group);
  }

  for (const ticket of Array.isArray(ticketRows) ? ticketRows : []) {
    const createdAt = new Date(ticket.createdAt || '');
    if (Number.isNaN(createdAt.getTime())) continue;

    const identity = getIdentity(ticket);
    if (!identity.clientId && !identity.clientCode && !identity.mobile && !identity.email && identity.names.length === 0) {
      if (range.period === 'weekly' && !isTicketFromDeletedClient(ticket, identity, createdAt)) {
        const weekdayIndex = (createdAt.getUTCDay() + 6) % 7;
        weeklyDailyCounts[weekdayIndex] += 1;
      }
      continue;
    }

    let target = resolveMatchingClientGroup(
      identity,
      groups,
      clientByCode,
      identityCandidates,
      groupMeta
    );
    if (!target) {
      if (isTicketFromDeletedClient(ticket, identity, createdAt)) {
        continue;
      }
      const clientKey = `ticket:${String(ticket.id)}`;
      target = groups.get(clientKey);
      if (!target) {
        target = makeClientGroup(clientKey, identity);
        groups.set(clientKey, target);
      }
      registerIdentity(identity, target);
    } else {
      if (
        (!target.mobile && identity.displayMobile) ||
        (identity.displayMobile && identity.mobile === normalizeMobile(target.mobile))
      ) {
        target.mobile = identity.displayMobile;
      }
      if ((!target.name || target.name === 'Client') && identity.displayName) {
        target.name = identity.displayName;
      }
    }

    if (range.period === 'weekly') {
      const weekdayIndex = (createdAt.getUTCDay() + 6) % 7;
      weeklyDailyCounts[weekdayIndex] += 1;
    }

    target.totalTickets += 1;
    const monthIndex = createdAt.getUTCMonth();
    target.monthlyCounts[monthIndex] += 1;
    if (String(ticket.status || '').trim().toLowerCase() === 'resolved') {
      target.resolvedTickets += 1;
    } else {
      target.openTickets += 1;
    }
  }

  const clients = [...groups.values()]
    .filter((client) => client.totalTickets > 0)
    .map((client) => ({
      ...client,
      averageTicketsPerMonth: Number(
        (client.totalTickets / Math.max(1, range.monthsCovered)).toFixed(2)
      ),
    }))
    .sort(compareClients);

  const leaderboard = clients.slice(0, 10);
  const monthlyBarChart =
    range.period === 'monthly'
      ? leaderboard.map((client) => ({
          clientKey: client.clientKey,
          name: client.name,
          totalTickets: client.totalTickets,
        }))
      : [];
  const yearlyLineChart =
    range.period === 'yearly'
      ? {
          months: MONTH_LABELS,
          series: leaderboard.map((client, index) => ({
            clientKey: client.clientKey,
            dataKey: `client${index}`,
            name: client.name,
            values: client.monthlyCounts,
          })),
        }
      : { months: [], series: [] };
  const weeklyWaveChart =
    range.period === 'weekly'
      ? WEEKDAY_LABELS.map((day, index) => ({
          day,
          totalTickets: weeklyDailyCounts[index],
        }))
      : [];

  return {
    period: range.period,
    month: range.month || null,
    week: range.week || null,
    year: range.year,
    monthsCovered: range.monthsCovered,
    leaderboard: leaderboard.map(({ monthlyCounts, ...client }) => client),
    clients: clients.map(({ monthlyCounts, ...client }) => client),
    monthlyBarChart,
    yearlyLineChart,
    weeklyWaveChart,
  };
}

function toTimestampMs(value) {
  if (!value) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function isDateInRange(value, range) {
  if (!range?.startAt || !range?.endAt) return true;
  const timestamp = toTimestampMs(value);
  return (
    Number.isFinite(timestamp) &&
    timestamp >= Date.parse(range.startAt) &&
    timestamp < Date.parse(range.endAt)
  );
}

function normalizeHistoryTicket(ticket) {
  return {
    id: String(ticket.id),
    subject: ticket.subject || '',
    status: ticket.status || 'open',
    priority: ticket.priority || 'medium',
    createdAt: ticket.createdAt,
    resolvedAt: ticket.resolvedAt || null,
    updatedAt: ticket.updatedAt,
  };
}

export function getClientHistoryIdentity(record, isClientRecord = false) {
  return getIdentity(record, isClientRecord);
}

export function buildClientHistoryReport(
  periodTicketRows = [],
  pagedTicketRows = [],
  range,
  { page = 1, pageSize = 50 } = {}
) {
  const priorityBreakdown = { high: 0, medium: 0, low: 0 };
  let totalTickets = 0;
  let openTickets = 0;
  let inProgressTickets = 0;
  let resolvedTickets = 0;

  for (const ticket of periodTicketRows) {
    if (!isDateInRange(ticket.createdAt, range)) {
      continue;
    }

    totalTickets += 1;
    const status = String(ticket.status || '').trim().toLowerCase();
    if (status === 'resolved') {
      resolvedTickets += 1;
    } else {
      openTickets += 1;
      if (status === 'in-progress') {
        inProgressTickets += 1;
      }
    }

    const priority = String(ticket.priority || 'medium').trim().toLowerCase();
    if (Object.hasOwn(priorityBreakdown, priority)) {
      priorityBreakdown[priority] += 1;
    }
  }

  const validPagedRows = pagedTicketRows.filter((ticket) => isDateInRange(ticket.createdAt, range));
  const hasMore = validPagedRows.length > pageSize;
  const tickets = validPagedRows.slice(0, pageSize).map(normalizeHistoryTicket);

  return {
    period: range.period,
    month: range.month || null,
    week: range.week || null,
    year: range.year,
    startAt: range.startAt,
    endAt: range.endAt,
    summary: {
      totalTickets,
      openTickets,
      inProgressTickets,
      resolvedTickets,
      priorityBreakdown,
    },
    tickets,
    page,
    pageSize,
    totalItems: totalTickets,
    totalPages: Math.max(1, Math.ceil(totalTickets / pageSize)),
    hasMore,
  };
}
