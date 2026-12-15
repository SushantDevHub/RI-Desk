import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from '../../config/db.js';
import {
  findTicketById,
  getAllTickets,
  updateTicket,
} from '../../utils/ticketStore.js';
import { getAllUsers } from '../../utils/userStore.js';
import {
  addInactivityAlertNotification,
  getAllNotifications,
} from '../../utils/notificationStore.js';
import { isTicketAssignedToUser, isTicketUnassigned } from './ticketAccess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const ALERTS_FALLBACK_FILE = path.join(DATA_DIR, 'ticket_inactivity_alerts.json');

export const DEFAULT_INACTIVITY_HOURS = 24;
export const DEFAULT_CHECK_INTERVAL_MINUTES = 10;
export const CLOSED_OR_RESOLVED_STATUSES = new Set(['resolved', 'closed']);

let schedulerTimer = null;
let initialCheckTimer = null;
let scanInFlightPromise = null;

export function getInactivityHours() {
  const parsed = Number(process.env.EMPLOYEE_INACTIVITY_ALERT_HOURS);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_INACTIVITY_HOURS;
}

export function getCheckIntervalMinutes() {
  const parsed = Number(process.env.EMPLOYEE_INACTIVITY_CHECK_MINUTES);
  if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 15) {
    return Math.round(parsed);
  }
  return DEFAULT_CHECK_INTERVAL_MINUTES;
}

export function isTicketClosedOrResolved(status) {
  const norm = String(status || '').trim().toLowerCase();
  return CLOSED_OR_RESOLVED_STATUSES.has(norm);
}

export function toUtcIso(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatInactivityDuration(elapsedMs) {
  const totalMinutes = Math.max(0, Math.floor(Number(elapsedMs || 0) / (60 * 1000)));
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;

  if (totalHours < 48) {
    return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
  }
  return remHours > 0
    ? `${days}d ${remHours}h (${totalHours}h)`
    : `${days}d (${totalHours}h)`;
}

export function formatDisplayDateTime(
  isoStr,
  timeZone = process.env.APP_TIMEZONE || 'Asia/Kolkata'
) {
  if (!isoStr) return 'No activity yet';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function buildAssignmentResetFields(nowIso = new Date().toISOString()) {
  const cleanIso = toUtcIso(nowIso) || new Date().toISOString();
  return {
    assignedAt: cleanIso,
    last_employee_action_at: null,
    last_employee_action_type: null,
    inactivity_alert_count: 0,
    last_inactivity_alert_at: null,
  };
}

export function buildUnassignedResetFields() {
  return {
    assignedAt: null,
    assignedEmployeeId: null,
    last_employee_action_at: null,
    last_employee_action_type: null,
    inactivity_alert_count: 0,
    last_inactivity_alert_at: null,
  };
}

export function buildEmployeeActionFields(
  actionLabel = 'Updated ticket',
  nowIso = new Date().toISOString()
) {
  const cleanIso = toUtcIso(nowIso) || new Date().toISOString();
  return {
    last_employee_action_at: cleanIso,
    last_employee_action_type: String(actionLabel || 'Updated ticket').trim().slice(0, 64),
    inactivity_alert_count: 0,
    last_inactivity_alert_at: null,
  };
}

export function resolveTicketAssignmentTimestamp(ticket) {
  if (!ticket) return null;
  const direct = toUtcIso(ticket.assignedAt);
  if (direct) return direct;

  const transferred = toUtcIso(ticket.lastTransferredAt);
  if (transferred) return transferred;

  if (Array.isArray(ticket.logs) && ticket.logs.length > 0) {
    for (let i = ticket.logs.length - 1; i >= 0; i -= 1) {
      const log = ticket.logs[i];
      if (!log) continue;
      const action = String(log.action || '').toLowerCase();
      const hasAssignmentFlag = Boolean(log.assignment?.newAssigned);
      if (
        hasAssignmentFlag ||
        action.includes('assignment') ||
        action.includes('transfer')
      ) {
        const logIso = toUtcIso(log.timestamp);
        if (logIso) return logIso;
      }
    }
  }

  return toUtcIso(ticket.createdAt);
}

function readFallbackAlerts() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(ALERTS_FALLBACK_FILE)) {
      fs.writeFileSync(ALERTS_FALLBACK_FILE, '[]', 'utf-8');
      return [];
    }
    const parsed = JSON.parse(fs.readFileSync(ALERTS_FALLBACK_FILE, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackAlerts(records) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ALERTS_FALLBACK_FILE, JSON.stringify(records, null, 2), 'utf-8');
  } catch {
    // Non-critical fallback write
  }
}

function hasExistingNotificationForCycle({
  ticketId,
  employeeId,
  cycleStartAt,
  cycleNumber,
}) {
  const all = getAllNotifications();
  return all.some(
    (n) =>
      n?.type === 'ticket_inactivity_alert' &&
      String(n.ticketId || '') === String(ticketId) &&
      Number(n.employeeId || 0) === Number(employeeId) &&
      String(n.cycleStartAt || '') === String(cycleStartAt) &&
      Number(n.cycleNumber || 0) === Number(cycleNumber)
  );
}

async function claimAlertCycle({
  ticketId,
  employeeId,
  cycleStartAt,
  cycleNumber,
  inactivityHours,
  sentAt,
}) {
  if (
    hasExistingNotificationForCycle({
      ticketId,
      employeeId,
      cycleStartAt,
      cycleNumber,
    })
  ) {
    return { claimed: false, id: null };
  }

  const recordId = `tia_${ticketId}_${employeeId}_c${cycleNumber}_${Date.now()}`;
  const pool = getPool();

  if (pool) {
    const [result] = await pool.execute(
      `INSERT IGNORE INTO ticket_inactivity_alerts
        (id, ticketId, employeeId, cycleStartAt, cycleNumber, notificationId, inactivityHours, sentAt)
       VALUES (?, ?, ?, ?, ?, '', ?, ?)`,
      [
        recordId,
        String(ticketId),
        Number(employeeId),
        String(cycleStartAt),
        Number(cycleNumber),
        Number(inactivityHours) || 24,
        String(sentAt),
      ]
    );
    if (!result || result.affectedRows === 0) {
      return { claimed: false, id: null };
    }
    return { claimed: true, id: recordId };
  }

  const alerts = readFallbackAlerts();
  const duplicate = alerts.some(
    (a) =>
      String(a.ticketId) === String(ticketId) &&
      Number(a.employeeId) === Number(employeeId) &&
      String(a.cycleStartAt) === String(cycleStartAt) &&
      Number(a.cycleNumber) === Number(cycleNumber)
  );
  if (duplicate) {
    return { claimed: false, id: null };
  }

  alerts.push({
    id: recordId,
    ticketId: String(ticketId),
    employeeId: Number(employeeId),
    cycleStartAt: String(cycleStartAt),
    cycleNumber: Number(cycleNumber),
    notificationId: '',
    inactivityHours: Number(inactivityHours) || 24,
    sentAt: String(sentAt),
  });
  writeFallbackAlerts(alerts);
  return { claimed: true, id: recordId };
}

async function attachNotificationIdToClaim(claimId, notificationId) {
  if (!claimId || !notificationId) return;
  const pool = getPool();
  if (pool) {
    await pool.execute(
      'UPDATE ticket_inactivity_alerts SET notificationId = ? WHERE id = ?',
      [String(notificationId), String(claimId)]
    );
    return;
  }

  const alerts = readFallbackAlerts();
  const next = alerts.map((a) =>
    a.id === claimId ? { ...a, notificationId: String(notificationId) } : a
  );
  writeFallbackAlerts(next);
}

export async function clearTicketInactivityAlertHistory(ticketId) {
  if (!ticketId) return;
  const strId = String(ticketId).trim();
  const pool = getPool();
  if (pool) {
    await pool.execute('DELETE FROM ticket_inactivity_alerts WHERE ticketId = ?', [strId]);
    return;
  }
  const alerts = readFallbackAlerts();
  const filtered = alerts.filter((a) => String(a.ticketId) !== strId);
  if (filtered.length !== alerts.length) {
    writeFallbackAlerts(filtered);
  }
}

/**
 * Records a genuine ticket-related action performed by the currently assigned employee
 * and resets the 24-hour inactivity monitoring clock.
 */
export async function recordEmployeeTicketAction(
  ticket,
  user,
  actionLabel = 'Opened ticket details',
  now = new Date()
) {
  if (!ticket || !user || user.role !== 'employee') {
    return ticket;
  }
  if (isTicketClosedOrResolved(ticket.status)) {
    return ticket;
  }
  if (!isTicketAssignedToUser(ticket, user)) {
    return ticket;
  }

  const nowIso = toUtcIso(now) || new Date().toISOString();
  const actionFields = buildEmployeeActionFields(actionLabel, nowIso);
  const updates = {
    ...(ticket.assignedAt ? {} : { assignedAt: resolveTicketAssignmentTimestamp(ticket) || nowIso }),
    ...actionFields,
  };

  const updated = await updateTicket(ticket.id, updates, {
    skipTouchUpdatedAt: true,
  });
  return updated || { ...ticket, ...updates };
}

export async function recordEmployeeTicketActionById(
  ticketId,
  user,
  actionLabel = 'Updated ticket',
  now = new Date()
) {
  if (!ticketId || !user || user.role !== 'employee') return null;
  const ticket = await findTicketById(ticketId);
  if (!ticket) return null;
  return await recordEmployeeTicketAction(ticket, user, actionLabel, now);
}

/**
 * Evaluates all open assigned tickets for 24h+ employee inactivity and emits
 * non-duplicate Admin-only notifications for each overdue 24h cycle.
 */
async function runInactivityScan({
  now = new Date(),
  inactivityHours = getInactivityHours(),
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const intervalMs = Number(inactivityHours) * 60 * 60 * 1000;

  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    return { checked: 0, alertsCreated: 0, alerts: [] };
  }

  const [tickets, users] = await Promise.all([getAllTickets(), getAllUsers()]);
  const userById = new Map(
    (Array.isArray(users) ? users : []).map((u) => [String(u.id), u])
  );

  const alerts = [];
  let checked = 0;

  for (const ticket of Array.isArray(tickets) ? tickets : []) {
    if (!ticket || isTicketUnassigned(ticket) || isTicketClosedOrResolved(ticket.status)) {
      continue;
    }

    const assignedEmpId = Number(ticket.assignedToId || ticket.assignedEmployeeId || 0);
    if (!Number.isFinite(assignedEmpId) || assignedEmpId <= 0) {
      continue;
    }

    const assignedEmployee = userById.get(String(assignedEmpId)) || null;
    if (assignedEmployee && assignedEmployee.role !== 'employee') {
      continue;
    }

    const assignedAtIso = resolveTicketAssignmentTimestamp(ticket);
    if (!assignedAtIso) {
      continue;
    }

    const lastActionIso = toUtcIso(ticket.last_employee_action_at);
    const baselineIso = lastActionIso || assignedAtIso;
    const baselineMs = Date.parse(baselineIso);
    if (!Number.isFinite(baselineMs)) {
      continue;
    }

    checked += 1;
    const elapsedMs = nowMs - baselineMs;
    if (elapsedMs < intervalMs) {
      continue;
    }

    const cycleNumber = Math.floor(elapsedMs / intervalMs);
    if (cycleNumber < 1) {
      continue;
    }

    const recordedCount = Number(ticket.inactivity_alert_count || 0);
    if (recordedCount >= cycleNumber) {
      continue;
    }

    const claim = await claimAlertCycle({
      ticketId: ticket.id,
      employeeId: assignedEmpId,
      cycleStartAt: baselineIso,
      cycleNumber,
      inactivityHours,
      sentAt: nowIso,
    });
    if (!claim.claimed) {
      continue;
    }

    const inactivityDuration = formatInactivityDuration(elapsedMs);
    const createdNotif = await addInactivityAlertNotification({
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber || ticket.id,
      ticketSubject: ticket.subject || ticket.category || 'Support Ticket',
      employeeId: assignedEmpId,
      employeeName: assignedEmployee?.name || ticket.assignedTo || 'Assigned Employee',
      employeeMobile: assignedEmployee?.mobileNumber || '',
      assignedAt: assignedAtIso,
      lastEmployeeActionAt: lastActionIso,
      lastEmployeeActionType: ticket.last_employee_action_type || null,
      inactivityMs: elapsedMs,
      inactivityDuration,
      cycleStartAt: baselineIso,
      cycleNumber,
      nowIso,
    });

    await attachNotificationIdToClaim(claim.id, createdNotif.id);

    await updateTicket(
      ticket.id,
      {
        ...(ticket.assignedAt ? {} : { assignedAt: assignedAtIso }),
        inactivity_alert_count: cycleNumber,
        last_inactivity_alert_at: nowIso,
      },
      { skipTouchUpdatedAt: true }
    );

    alerts.push(createdNotif);
  }

  return {
    checked,
    alertsCreated: alerts.length,
    alerts,
  };
}

export async function checkEmployeeTicketInactivity(options = {}) {
  if (scanInFlightPromise) {
    await scanInFlightPromise;
  }
  const currentRun = runInactivityScan(options).finally(() => {
    if (scanInFlightPromise === currentRun) {
      scanInFlightPromise = null;
    }
  });
  scanInFlightPromise = currentRun;
  return await currentRun;
}

export function startInactivityScheduler({
  checkIntervalMinutes = getCheckIntervalMinutes(),
  initialDelayMs = 3000,
} = {}) {
  stopInactivityScheduler();

  const safeMinutes =
    Number.isFinite(Number(checkIntervalMinutes)) && Number(checkIntervalMinutes) >= 1
      ? Number(checkIntervalMinutes)
      : DEFAULT_CHECK_INTERVAL_MINUTES;
  const intervalMs = safeMinutes * 60 * 1000;

  const executeScanSafely = async () => {
    try {
      const result = await checkEmployeeTicketInactivity();
      if (result.alertsCreated > 0) {
        console.log(
          `[Inactivity Monitor] Emitted ${result.alertsCreated} Admin inactivity alert(s) across ${result.checked} active assigned ticket(s).`
        );
      }
    } catch (err) {
      console.error('[Inactivity Monitor] Scheduled scan error:', err.message);
    }
  };

  initialCheckTimer = setTimeout(() => {
    initialCheckTimer = null;
    executeScanSafely();
  }, Math.max(0, Number(initialDelayMs) || 0));
  if (typeof initialCheckTimer.unref === 'function') {
    initialCheckTimer.unref();
  }

  schedulerTimer = setInterval(executeScanSafely, intervalMs);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }

  console.log(
    `[Inactivity Monitor] Scheduler active: checking every ${safeMinutes} min (alert threshold: ${getInactivityHours()}h).`
  );
  return { checkIntervalMinutes: safeMinutes };
}

export function stopInactivityScheduler() {
  if (initialCheckTimer) {
    clearTimeout(initialCheckTimer);
    initialCheckTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
