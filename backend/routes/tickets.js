
import express from 'express';

import {
  getAllTickets,
  findTicketById,
  addTicket,
  updateTicket,
  deleteTicket,
} from '../utils/ticketStore.js';

import { syncClientsWithTickets } from '../utils/clientStore.js';
import { getAllUsers } from '../utils/userStore.js';
import { addNotification } from '../utils/notificationStore.js';
import { isSafeScreenshotDataUrl } from '../modules/tickets/ticketValidation.js';
import {
  canAccessTicket,
  canEmployeeChangeTicketStatus,
  canEmployeeDeleteTicket,
  canEmployeeEditTicketFields,
  canViewTicket,
  filterInternalNoteLogs,
  isTicketAssignedToUser,
} from '../modules/tickets/ticketAccess.js';
import {
  buildAssignmentResetFields,
  buildEmployeeActionFields,
  buildUnassignedResetFields,
  clearTicketInactivityAlertHistory,
  isTicketClosedOrResolved,
  recordEmployeeTicketAction,
} from '../modules/tickets/inactivityMonitorService.js';
import {
  isValidEntityStatusValue,
  getEntityStatusLabel,
  getStatusesByEntity,
  slugifyStatusValue,
} from '../utils/statusStore.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { EMAIL_REGEX, isSafeStringId, parsePositiveInt } from '../utils/inputValidation.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import {
  getCommentsByTicketId,
  addTicketComment,
  getTicketTrackingStatus,
  revokeTicketTrackingTokens,
  issueTrackingToken,
} from '../utils/ticketTrackingStore.js';

const router = express.Router();

const PRIORITY_ORDER = {
  high: 1,
  medium: 2,
  low: 3,
};

function capitalize(str = '') {
  if (!str) return '';
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

function formatStatus(status = '') {
  if (status === 'in-progress') return 'In Progress';
  if (status === 'resolved') return 'Resolved';
  if (status === 'open') return 'Open';
  return capitalize(status);
}

function buildChangeSentence(change) {
  const fieldName = change.field === 'Assignment' ? 'Assigned Status' : change.field;
  const oldVal = change.oldValue || 'None';
  const newVal = change.newValue || 'None';
  return `${fieldName} changed from "${oldVal}" to "${newVal}"`;
}

function buildLogMessage(changes = [], action = '') {
  if (!changes || changes.length === 0) return action || 'Ticket updated';
  if (action === 'Ticket Created') {
    return `Ticket created with ${changes
      .map((c) => `${c.field === 'Assignment' ? 'Assigned Status' : c.field}: "${c.newValue}"`)
      .join(', ')}`;
  }
  return changes.map(buildChangeSentence).join(' • ');
}

function createLogEntry({
  performedBy = 'Admin User',
  performedByRole = 'admin',
  action = 'Updated',
  changes = [],
  priority = null,
  status = null,
  assignment = null,
  transferDetails = null,
  message = null,
}) {
  const generatedMessage = message || buildLogMessage(changes, action);
  return {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString(),
    performedBy,
    performedByRole,
    action,
    message: generatedMessage,
    priority,
    status,
    assignment,
    transferDetails,
    changes,
  };
}

function getOrSynthesizeLogs(ticket) {
  if (!ticket) return [];

  const isAssigned = Boolean(ticket.assignedTo || ticket.assignedToId);
  const actualIsAssigned = isAssigned;
  const employeeName = ticket.assignedTo || null;
  const actualAssignmentText = isAssigned
    ? `Assigned (${employeeName})`
    : 'Not Assigned (Unassigned)';
  const actualPriority = capitalize(ticket.priority || 'medium');
  const actualStatus = formatStatus(ticket.status || 'open');
  const actualDescription = (ticket.description || '').trim();
  const actualCategory = capitalize(ticket.category || 'Recharge');
  const actualSubject = (ticket.subject || '').trim();

  let logs = [];
  if (Array.isArray(ticket.logs) && ticket.logs.length > 0) {
    logs = ticket.logs.map((log) => ({ ...log }));
  } else {
    // Initial creation log
    const initialLog = {
      id: `log_init_${ticket.id || Date.now()}`,
      timestamp: ticket.createdAt || new Date().toISOString(),
      performedBy: ticket.createdBy || 'Admin User',
      performedByRole: 'admin',
      action: 'Ticket Created',
      priority: {
        old: null,
        new: ticket.priority || 'medium',
      },
      status: {
        old: null,
        new: ticket.status || 'open',
      },
      assignment: {
        old: null,
        new: employeeName,
        oldAssigned: false,
        newAssigned: isAssigned,
      },
      changes: [
        {
          field: 'Priority',
          oldValue: 'None',
          newValue: actualPriority,
        },
        {
          field: 'Status',
          oldValue: 'None',
          newValue: actualStatus,
        },
        {
          field: 'Assignment',
          oldValue: 'None',
          newValue: actualAssignmentText,
          isAssigned,
        },
        {
          field: 'Description',
          oldValue: 'None',
          newValue: actualDescription || 'No description provided',
        },
      ],
      message: `Ticket created with Priority: "${actualPriority}", Status: "${actualStatus}", Assignment: "${actualAssignmentText}"`,
    };

    logs = [initialLog];
  }

  // Track the latest logged state across all logs in chronological order
  const lastLoggedState = {
    priority: null,
    status: null,
    assignment: null,
    isAssigned: null,
    description: null,
    category: null,
    subject: null,
  };

  logs.forEach((log) => {
    if (log.priority && log.priority.new !== undefined && log.priority.new !== null) {
      lastLoggedState.priority = capitalize(log.priority.new);
    }
    if (log.status && log.status.new !== undefined && log.status.new !== null) {
      lastLoggedState.status = formatStatus(log.status.new);
    }
    if (log.assignment) {
      if (log.assignment.newAssigned !== undefined) {
        lastLoggedState.isAssigned = Boolean(log.assignment.newAssigned);
      }
      if (log.assignment.new !== undefined && log.assignment.new !== null) {
        lastLoggedState.assignment = log.assignment.newAssigned
          ? `Assigned (${log.assignment.new})`
          : 'Not Assigned (Unassigned)';
      }
    }
    if (Array.isArray(log.changes)) {
      log.changes.forEach((c) => {
        if (!c || !c.field) return;
        const f = String(c.field).toLowerCase();
        if (f === 'priority') lastLoggedState.priority = capitalize(c.newValue);
        if (f === 'status') lastLoggedState.status = formatStatus(c.newValue);
        if (f === 'assignment') {
          lastLoggedState.assignment = c.newValue;
          lastLoggedState.isAssigned =
            c.newAssigned ?? c.isAssigned ?? (c.newValue && !c.newValue.includes('Not Assigned'));
        }
        if (f === 'description') lastLoggedState.description = c.newValue;
        if (f === 'category') lastLoggedState.category = capitalize(c.newValue);
        if (f === 'subject') lastLoggedState.subject = c.newValue;
      });
    }
  });

  // Reconcile any divergence between the last logged state and the current ticket state
  const missingChanges = [];

  if (lastLoggedState.priority && lastLoggedState.priority !== actualPriority) {
    missingChanges.push({
      field: 'Priority',
      oldValue: lastLoggedState.priority,
      newValue: actualPriority,
    });
  }

  if (lastLoggedState.status && lastLoggedState.status !== actualStatus) {
    missingChanges.push({
      field: 'Status',
      oldValue: lastLoggedState.status,
      newValue: actualStatus,
    });
  }

  if (lastLoggedState.assignment && lastLoggedState.assignment !== actualAssignmentText) {
    missingChanges.push({
      field: 'Assignment',
      oldValue: lastLoggedState.assignment,
      newValue: actualAssignmentText,
      oldAssigned: Boolean(lastLoggedState.isAssigned),
      newAssigned: actualIsAssigned,
    });
  }

  if (
    lastLoggedState.description !== null &&
    actualDescription &&
    lastLoggedState.description.trim() !== actualDescription
  ) {
    missingChanges.push({
      field: 'Description',
      oldValue: lastLoggedState.description || 'None',
      newValue: actualDescription || 'None',
    });
  }

  if (lastLoggedState.category && lastLoggedState.category !== actualCategory) {
    missingChanges.push({
      field: 'Category',
      oldValue: lastLoggedState.category,
      newValue: actualCategory,
    });
  }

  if (lastLoggedState.subject && actualSubject && lastLoggedState.subject !== actualSubject) {
    missingChanges.push({
      field: 'Subject',
      oldValue: lastLoggedState.subject,
      newValue: actualSubject,
    });
  }

  if (missingChanges.length > 0) {
    const reconciledLog = createLogEntry({
      performedBy: ticket.resolvedBy || 'Admin User',
      performedByRole: ticket.resolvedBy ? 'admin' : 'employee',
      action: missingChanges
        .map((c) => `${c.field === 'Assignment' ? 'Assignment' : c.field} Changed`)
        .join(', '),
      priority: {
        old: lastLoggedState.priority || actualPriority,
        new: actualPriority,
      },
      status: {
        old: lastLoggedState.status || actualStatus,
        new: actualStatus,
      },
      assignment: {
        old: lastLoggedState.assignment || 'Not Assigned (Unassigned)',
        new: actualAssignmentText,
        oldAssigned: Boolean(lastLoggedState.isAssigned),
        newAssigned: actualIsAssigned,
      },
      changes: missingChanges,
      timestamp: ticket.updatedAt || new Date().toISOString(),
    });
    logs.push(reconciledLog);
  }

  return logs;
}

function requireTicketAccess(ticket, user, res) {
  if (canAccessTicket(ticket, user)) return true;
  res.status(404).json({ error: 'Ticket not found.' });
  return false;
}

function requireTicketUpdateAccess(ticket, user, updates, res) {
  if (canAccessTicket(ticket, user) || canEmployeeEditTicketFields(ticket, user, updates)) {
    return true;
  }
  res.status(404).json({ error: 'Ticket not found.' });
  return false;
}

function requireTicketDeleteAccess(ticket, user, res) {
  if (canAccessTicket(ticket, user) || canEmployeeDeleteTicket(ticket, user)) {
    return true;
  }
  res.status(404).json({ error: 'Ticket not found.' });
  return false;
}

function requireTicketView(ticket, user, res) {
  if (canViewTicket(ticket, user)) return true;
  res.status(404).json({ error: 'Ticket not found.' });
  return false;
}

function getVisibleTicketLogs(ticket, user) {
  const logs = getOrSynthesizeLogs(ticket);
  return user?.role === 'admin' ? logs : filterInternalNoteLogs(logs);
}

function getVisibleTicket(ticket, user) {
  if (user?.role === 'admin') return ticket;
  return { ...ticket, logs: getVisibleTicketLogs(ticket, user) };
}

// --------------------------------------------------
// GET /api/tickets
// List tickets and statistics
// --------------------------------------------------

router.get('/', authenticate, async (req, res) => {
  try {
    const { status: qStatus, priority: qPriority, assignedToId: qAssignedToId } = req.query || {};
    if (
      (qStatus !== undefined && typeof qStatus !== 'string') ||
      (qPriority !== undefined && typeof qPriority !== 'string') ||
      (qAssignedToId !== undefined && typeof qAssignedToId !== 'string')
    ) {
      return res.status(400).json({ error: 'Invalid ticket filter parameters.' });
    }
    const cleanQStatus = qStatus ? qStatus.trim().toLowerCase() : '';
    const cleanQPriority = qPriority ? qPriority.trim().toLowerCase() : '';
    const cleanQAssigned = qAssignedToId ? qAssignedToId.trim() : '';

    if (cleanQStatus && !/^[a-z0-9_-]{1,60}$/.test(cleanQStatus)) {
      return res.status(400).json({ error: 'Invalid status filter.' });
    }
    if (cleanQPriority && !['low', 'medium', 'high'].includes(cleanQPriority)) {
      return res.status(400).json({ error: 'Invalid priority filter.' });
    }
    if (cleanQAssigned && !parsePositiveInt(cleanQAssigned)) {
      return res.status(400).json({ error: 'Invalid assigned employee filter.' });
    }

    const allTickets = await getAllTickets();
    const tickets =
      req.user.role === 'admin'
        ? allTickets
        : allTickets.filter((ticket) => canViewTicket(ticket, req.user));

    const openTickets = tickets.filter(
      (ticket) => ticket.status !== 'resolved'
    );

    const stats = {
      open: openTickets.length,
      high: openTickets.filter(
        (ticket) => ticket.priority === 'high'
      ).length,
      medium: openTickets.filter(
        (ticket) => ticket.priority === 'medium'
      ).length,
      low: openTickets.filter(
        (ticket) => ticket.priority === 'low'
      ).length,
    };

    const sortedTickets = [...tickets]
      .filter((t) => {
        if (cleanQStatus && String(t.status) !== cleanQStatus) return false;
        if (cleanQPriority && String(t.priority) !== cleanQPriority) return false;
        if (
          cleanQAssigned &&
          String(t.assignedToId ?? '') !== cleanQAssigned
        ) {
          return false;
        }
        return true;
      })
      .map((t) => ({
        ...t,
        logs: getVisibleTicketLogs(t, req.user),
      }))
      .sort((a, b) => {
      const timeA = new Date(a.createdAt || 0).getTime();
      const timeB = new Date(b.createdAt || 0).getTime();
      if (!isNaN(timeA) && !isNaN(timeB) && timeB !== timeA) {
        return timeB - timeA;
      }
      return String(b.id || '').localeCompare(String(a.id || ''), undefined, {
        numeric: true,
      });
    });

    return res.json({ tickets: sortedTickets, stats });
  } catch (error) {
    console.error('Get tickets error:', error);

    return res.status(500).json({
      error: 'Failed to load tickets.',
    });
  }
});

// --------------------------------------------------
// GET /api/tickets/employees
// Fetch all employees for assignment dropdown (admin and employee)
// --------------------------------------------------

router.get('/employees', authenticate, async (req, res) => {
  try {
    const users = await getAllUsers();
    const employees = users
      .filter((user) => String(user.role || '').trim().toLowerCase() === 'employee')
      .map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email || '',
        mobileNumber: user.mobileNumber,
        role: user.role,
        status: String(user.status || 'active').trim().toLowerCase() || 'active',
      }));

    return res.json({ employees });
  } catch (error) {
    console.error('Get ticket employees error:', error);
    return res.status(500).json({ error: 'Failed to load employees.' });
  }
});

// --------------------------------------------------
// GET /api/tickets/admin-contact
// Fetch admin contact details for employee help/query
// --------------------------------------------------

router.get('/admin-contact', authenticate, async (req, res) => {
  try {
    const allUsers = await getAllUsers();
    const admin = allUsers.find((u) => u.role === 'admin') || {
      id: 1,
      name: 'Admin User',
      email: 'admin@ridesk.com',
      mobileNumber: '9876543210',
    };

    return res.json({
      admin: {
        id: admin.id,
        name: admin.name || 'Admin User',
        email: admin.email || 'admin@ridesk.com',
        mobileNumber: admin.mobileNumber || '9876543210',
      },
    });
  } catch (error) {
    console.error('Get admin contact error:', error);
    return res.status(500).json({ error: 'Failed to load admin contact.' });
  }
});

// --------------------------------------------------
// POST /api/tickets
// Create a ticket
// --------------------------------------------------

router.post('/', authenticate, async (req, res) => {
  try {
    if (!['admin', 'employee'].includes(req.user?.role)) {
      return res.status(403).json({
        error: 'Only administrators and employees can create tickets.',
      });
    }
    const {
      subject,
      description,
      priority = 'medium',
      userType = 'client',
      client = '',
      customer = '',
      clientMobile = '',
      customerMobile = '',
      clientEmail = '',
      customerEmail = '',
      email = '',
      category = 'recharge',
      status = 'open',
    } = req.body;

    // Validate required fields
    if (typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({
        error: 'Description is required.',
      });
    }
    if (description.trim().length > 250) {
      return res.status(400).json({
        error: 'Description cannot exceed 250 characters.',
      });
    }

    // Validate category (up to 75 characters)
    const cleanedCategory = typeof category === 'string' ? category.trim() : '';
    if (!cleanedCategory) {
      return res.status(400).json({
        error: 'Category is required.',
      });
    }
    if (cleanedCategory.length > 75) {
      return res.status(400).json({
        error: 'Category cannot exceed 75 characters.',
      });
    }

    // Validate priority
    if (!['low', 'medium', 'high'].includes(priority)) {
      return res.status(400).json({
        error: 'Priority must be low, medium, or high.',
      });
    }

    // Validate status against Status Master (defaulting cleanly to first active Status Master entry)
    const activeTicketStatuses = await getStatusesByEntity('ticket', { includeInactive: false });
    const rawRequestedStatus = String(status || '').trim();
    const normalizedCreateStatus = slugifyStatusValue(
      rawRequestedStatus || activeTicketStatuses[0]?.value || 'open'
    );
    if (activeTicketStatuses.length > 0) {
      if (!(await isValidEntityStatusValue('ticket', normalizedCreateStatus))) {
        return res.status(400).json({
          error: 'Invalid status.',
        });
      }
    } else if (rawRequestedStatus && rawRequestedStatus.toLowerCase() !== 'open') {
      return res.status(400).json({
        error: 'No active ticket statuses configured in Masters.',
      });
    }

    const requestedAssigneeId = req.body?.assignedToId;
    if (
      requestedAssigneeId !== undefined &&
      requestedAssigneeId !== null &&
      String(requestedAssigneeId).trim() &&
      String(requestedAssigneeId).trim().toLowerCase() !== 'unassigned'
    ) {
      return res.status(400).json({
        error: 'New tickets must be created unassigned. An administrator can assign them afterward.',
      });
    }

    // Generate the next ticket ID
    const tickets = await getAllTickets();

    const nextNumber =
      tickets.reduce((max, ticket) => {
        const match = String(ticket.id).match(/^TKT-(\d+)$/);

        return match
          ? Math.max(max, Number(match[1]))
          : max;
      }, 1000) + 1;

    // Authenticated ticket creation always starts unassigned.
    const isAssigned = false;
    const employeeName = null;
    const createdAt = new Date().toISOString();

    const initialLog = createLogEntry({
      performedBy:
        req.user.name || (req.user.role === 'admin' ? 'Admin User' : 'Employee'),
      performedByRole: req.user.role || 'admin',
      action: 'Ticket Created',
      priority: {
        old: null,
        new: priority,
      },
      status: {
        old: null,
        new: normalizedCreateStatus,
      },
      assignment: {
        old: null,
        new: employeeName,
        oldAssigned: false,
        newAssigned: isAssigned,
      },
      changes: [
        {
          field: 'Priority',
          oldValue: 'None',
          newValue: capitalize(priority),
        },
        {
          field: 'Status',
          oldValue: 'None',
          newValue: await getEntityStatusLabel('ticket', normalizedCreateStatus),
        },
        {
          field: 'Assignment',
          oldValue: 'None',
          newValue: isAssigned ? `Assigned (${employeeName})` : 'Not Assigned (Unassigned)',
          isAssigned,
        },
        {
          field: 'Description',
          oldValue: 'None',
          newValue: description.trim() || 'No description provided',
        },
      ],
    });

    const finalClient = String(client || customer || '').trim().slice(0, 150);
    const finalClientMobile = String(clientMobile || customerMobile || '').trim().slice(0, 32);
    const finalEmail = String(clientEmail || customerEmail || email || '').trim().slice(0, 150);

    if (finalEmail && !EMAIL_REGEX.test(finalEmail)) {
      return res.status(400).json({ error: 'Please enter a valid client email address.' });
    }

    const rawAmount = req.body.amount;
    let parsedAmount = null;
    if (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '') {
      parsedAmount = Number(rawAmount);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 100000000) {
        return res.status(400).json({ error: 'Amount must be a valid non-negative number.' });
      }
    }

    const rawScreenshot = typeof req.body.screenshot === 'string' && req.body.screenshot.trim()
      ? req.body.screenshot.trim()
      : null;
    if (rawScreenshot && !isSafeScreenshotDataUrl(rawScreenshot)) {
      return res.status(400).json({
        error: 'Invalid attachment format. Only PNG, JPG, GIF, or WEBP image data URIs up to 5MB are allowed.',
      });
    }

    const ticketSubject =
      typeof subject === 'string' && subject.trim()
        ? subject.trim().slice(0, 200)
        : description && description.trim()
        ? description.trim().slice(0, 60)
        : `${capitalize(cleanedCategory)} Request`;

    const resolvedAt = normalizedCreateStatus === 'resolved' ? createdAt : null;
    const resolution = resolvedAt ? '< 1 min' : null;
    const resolvedBy = resolvedAt
      ? req.user.name || (req.user.role === 'admin' ? 'Admin User' : 'Employee')
      : null;
    const resolvedById = resolvedAt ? req.user.id : null;

    const ticket = {
      id: `TKT-${nextNumber}`,
      subject: ticketSubject,
      userType: 'client',
      client: finalClient,
      customer: finalClient,
      clientMobile: finalClientMobile,
      customerMobile: finalClientMobile,
      clientEmail: finalEmail,
      customerEmail: finalEmail,
      email: finalEmail,
      category: cleanedCategory,
      description: description.trim(),
      priority,
      status: normalizedCreateStatus,
      createdBy: req.user.name || String(req.user.id),
      createdById: req.user.id,

      assignedTo: null,
      assignedToId: null,
      assignedEmployeeId: null,
      isUnassigned: true,

      resolvedAt,
      resolution,
      resolutionTime: resolution,
      resolvedBy,
      resolvedById,

      operator: (req.body.operator || req.body.providerName) ? String(req.body.operator || req.body.providerName).trim().slice(0, 150) : null,
      providerName: (req.body.providerName || req.body.operator) ? String(req.body.providerName || req.body.operator).trim().slice(0, 150) : null,
      transactionId: req.body.transactionId ? String(req.body.transactionId).trim().slice(0, 100) : null,
      amount: parsedAmount,
      screenshot: rawScreenshot,

      createdAt,
      updatedAt: createdAt,
      logs: [initialLog],
      activityLog: [initialLog],
    };

    await addTicket(ticket);
    try {
      syncClientsWithTickets();
    } catch (syncErr) {
      console.warn('Ticket client sync error:', syncErr.message);
    }

    return res.status(201).json({
      message: 'Ticket created successfully.',
      ticket,
      notification: null,
    });
  } catch (error) {
    console.error('Create ticket error:', error);

    return res.status(500).json({
      error: 'Failed to create ticket.',
    });
  }
});



// --------------------------------------------------
// PATCH /api/tickets/:id/assign
// Assign a ticket to an employee (admin only)
// --------------------------------------------------

router.patch(
  '/:id/assign',
  requireAdmin,
  async (req, res) => {
    try {
      if (!isSafeStringId(req.params.id)) {
        return res.status(400).json({ error: 'Invalid ticket ID.' });
      }

      const { employeeId } = req.body || {};

      if (employeeId === undefined || employeeId === null) {
        return res.status(400).json({
          error: 'Employee ID is required.',
        });
      }

      const parsedEmpId = parsePositiveInt(employeeId);
      if (!parsedEmpId) {
        return res.status(400).json({ error: 'Invalid employee ID.' });
      }

      const allUsers = await getAllUsers();
      const employee = allUsers.find(
        (user) =>
          Number(user.id) === parsedEmpId &&
          user.role === 'employee'
      );

      if (!employee) {
        return res.status(404).json({
          error: 'Employee not found.',
        });
      }

      const existing = await findTicketById(req.params.id);

      if (!existing) {
        return res.status(404).json({
          error: 'Ticket not found.',
        });
      }

      const oldEmployeeName = existing.assignedTo || null;
      const oldIsAssigned = Boolean(existing.assignedTo || existing.assignedToId);
      const newEmployeeName = employee ? employee.name : null;
      const newIsAssigned = Boolean(employee);

      const assignLog = createLogEntry({
        performedBy: req.user.name || 'Admin User',
        performedByRole: req.user.role || 'admin',
        action: 'Assignment Updated',
        priority: {
          old: existing.priority || 'medium',
          new: existing.priority || 'medium',
        },
        status: {
          old: existing.status || 'open',
          new: existing.status || 'open',
        },
        assignment: {
          old: oldEmployeeName,
          new: newEmployeeName,
          oldAssigned: oldIsAssigned,
          newAssigned: newIsAssigned,
        },
        changes: [
          {
            field: 'Assignment',
            oldValue: oldIsAssigned
              ? `Assigned (${oldEmployeeName})`
              : 'Not Assigned (Unassigned)',
            newValue: newIsAssigned
              ? `Assigned (${newEmployeeName})`
              : 'Not Assigned (Unassigned)',
            oldAssigned: oldIsAssigned,
            newAssigned: newIsAssigned,
          },
        ],
      });

      const currentLogs = getOrSynthesizeLogs(existing);
      const nowIso = new Date().toISOString();
      const assigneeChanged = String(existing.assignedToId || '') !== String(employee.id);

      const updated = await updateTicket(req.params.id, {
        assignedTo: employee.name,
        assignedToId: employee.id,
        assignedEmployeeId: employee.id,
        ...(assigneeChanged
          ? buildAssignmentResetFields(nowIso)
          : !existing.assignedAt
          ? { assignedAt: nowIso }
          : {}),
        logs: [...currentLogs, assignLog],
        updatedAt: nowIso,
      });

      if (!updated) {
        return res.status(404).json({
          error: 'Ticket not found.',
        });
      }

      let createdNotification = null;
      try {
        createdNotification = addNotification({
          recipientId: employee.id,
          recipientName: employee.name,
          senderId: req.user.id,
          senderName: req.user.name || 'Admin User',
          ticketId: updated.id,
          ticketNumber: updated.ticketNumber || updated.id,
          ticketSubject: updated.subject || updated.category || 'Ticket',
          type: 'ticket_assigned',
        });
      } catch (notifErr) {
        console.error('Failed to create assignment notification on assign route:', notifErr);
      }

      return res.json({
        message: 'Ticket assigned successfully.',
        ticket: updated,
        notification: createdNotification,
      });
    } catch (error) {
      console.error('Assign ticket error:', error);

      return res.status(500).json({
        error: 'Failed to assign ticket.',
      });
    }
  }
);

// --------------------------------------------------
// POST /api/tickets/:id/transfer
// Transfer a ticket to another employee with work left description
// Accessible by BOTH Admin and Employees!
// --------------------------------------------------

router.post('/:id/transfer', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }

    const { transferToId, workLeftDescription } = req.body || {};

    if (!transferToId) {
      return res.status(400).json({ error: 'Please select an employee to transfer to.' });
    }
    const parsedTargetId = parsePositiveInt(transferToId);
    if (!parsedTargetId) {
      return res.status(400).json({ error: 'Invalid target employee ID.' });
    }

    const trimmedNotes = typeof workLeftDescription === 'string' ? workLeftDescription.trim() : '';
    if (!trimmedNotes) {
      return res.status(400).json({ error: 'Please describe the work done or work left on this ticket.' });
    }

    if (trimmedNotes.length > 250) {
      return res.status(400).json({ error: 'Work left description cannot exceed 250 characters.' });
    }

    const allUsers = await getAllUsers();
    const targetEmployee = allUsers.find(
      (user) =>
        Number(user.id) === parsedTargetId &&
        user.role === 'employee'
    );

    if (!targetEmployee) {
      return res.status(404).json({ error: 'Target employee not found.' });
    }

    if (targetEmployee.status === 'inactive') {
      return res.status(400).json({ error: 'Cannot transfer ticket to an inactive employee.' });
    }

    const existing = await findTicketById(req.params.id);
    if (!requireTicketAccess(existing, req.user, res)) return;
    if (req.user.role !== 'admin' && !isTicketAssignedToUser(existing, req.user)) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }

    const oldEmployeeName = existing.assignedTo || null;
    const oldIsAssigned = Boolean(existing.assignedTo || existing.assignedToId);
    const newEmployeeName = targetEmployee.name;

    if (existing.assignedToId && String(existing.assignedToId) === String(targetEmployee.id)) {
      return res.status(400).json({ error: `Ticket is already assigned to ${newEmployeeName}.` });
    }

    if (String(req.user.id) === String(targetEmployee.id)) {
      return res.status(400).json({
        error: 'You cannot transfer a ticket to yourself. Please select another employee.',
      });
    }

    const performerName = req.user.name || (req.user.role === 'admin' ? 'Admin User' : 'Employee');
    const performerRole = req.user.role || 'employee';

    const transferLog = createLogEntry({
      performedBy: performerName,
      performedByRole: performerRole,
      action: 'Ticket Transferred',
      priority: {
        old: existing.priority || 'medium',
        new: existing.priority || 'medium',
      },
      status: {
        old: existing.status || 'open',
        new: existing.status || 'open',
      },
      assignment: {
        old: oldEmployeeName,
        new: newEmployeeName,
        oldAssigned: oldIsAssigned,
        newAssigned: true,
      },
      transferDetails: {
        from: oldEmployeeName || 'Unassigned',
        to: newEmployeeName,
        workLeft: trimmedNotes,
        transferredBy: performerName,
        transferredByRole: performerRole,
      },
      changes: [
        {
          field: 'Assignment',
          oldValue: oldIsAssigned
            ? `Assigned (${oldEmployeeName})`
            : 'Not Assigned (Unassigned)',
          newValue: `Assigned (${newEmployeeName})`,
          oldAssigned: oldIsAssigned,
          newAssigned: true,
        },
        {
          field: 'Work Left / Transfer Note',
          oldValue: existing.transferNotes || '—',
          newValue: trimmedNotes,
        },
      ],
      message: `Ticket transferred from "${oldEmployeeName || 'Unassigned'}" to "${newEmployeeName}" by ${performerName}. Work Left: "${trimmedNotes}"`,
    });

    const currentLogs = getOrSynthesizeLogs(existing);
    const nowIso = new Date().toISOString();

    const updated = await updateTicket(req.params.id, {
      assignedTo: newEmployeeName,
      assignedToId: targetEmployee.id,
      assignedEmployeeId: targetEmployee.id,
      ...buildAssignmentResetFields(nowIso),
      transferNotes: trimmedNotes,
      lastTransferredAt: nowIso,
      lastTransferredBy: performerName,
      logs: [...currentLogs, transferLog],
      updatedAt: nowIso,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }

    let createdNotification = null;
    try {
      createdNotification = addNotification({
        recipientId: targetEmployee.id,
        recipientName: newEmployeeName,
        senderId: req.user.id,
        senderName: performerName,
        ticketId: existing.id,
        ticketNumber: existing.ticketNumber || existing.id,
        ticketSubject: existing.subject || existing.category || 'Ticket',
        workLeft: trimmedNotes,
        type: 'ticket_transferred',
      });
    } catch (notifErr) {
      console.error('Failed to create transfer notification:', notifErr);
    }

    return res.json({
      message: `Ticket successfully transferred to ${newEmployeeName}.`,
      ticket: getVisibleTicket(updated, req.user),
      log: transferLog,
      notification: createdNotification,
    });
  } catch (error) {
    console.error('Transfer ticket error:', error);
    return res.status(500).json({ error: 'Failed to transfer ticket.' });
  }
});

function calculateResolutionTime(createdAt, resolvedAt) {
  if (!createdAt) return '< 1 min';
  const start = new Date(createdAt).getTime();
  const end = new Date(resolvedAt || new Date()).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) {
    return '< 1 min';
  }
  const diffMs = end - start;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) {
    const remHours = diffHours % 24;
    return remHours > 0 ? `${diffDays}d ${remHours}h` : `${diffDays}d`;
  }
  if (diffHours > 0) {
    const remMins = diffMins % 60;
    return remMins > 0 ? `${diffHours}h ${remMins}m` : `${diffHours}h`;
  }
  if (diffMins > 0) {
    return `${diffMins} min${diffMins > 1 ? 's' : ''}`;
  }
  return '< 1 min';
}

// --------------------------------------------------
// PATCH /api/tickets/:id
// Update ticket status, priority, or category
// (Admins and employees)
// --------------------------------------------------

router.patch('/:id', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }

    const existing = await findTicketById(req.params.id);
    if (!requireTicketUpdateAccess(existing, req.user, req.body, res)) return;

    const {
      status,
      priority,
      category,
      description,
      subject,
      assignedToId,
      client,
      customer,
      clientMobile,
      customerMobile,
      clientEmail,
      customerEmail,
      email,
      userType,
    } = req.body;
    const updates = {};
    const changes = [];

    const oldPriority = existing.priority || 'medium';
    let newPriority = oldPriority;

    const oldStatus = existing.status || 'open';
    let newStatus = oldStatus;

    const isAssigned = Boolean(existing.assignedTo || existing.assignedToId);
    const employeeName = existing.assignedTo || null;
    let newAssignedTo = employeeName;
    let newIsAssigned = isAssigned;

    // Client Name updates
    if (client !== undefined || customer !== undefined) {
      const incomingClient = client !== undefined ? client : customer;
      const oldClient = (existing.client || existing.customer || '').trim();
      const newClient = incomingClient !== undefined ? String(incomingClient).trim() : oldClient;
      if (oldClient !== newClient) {
        changes.push({
          field: 'Client',
          oldValue: oldClient || 'None',
          newValue: newClient || 'None',
        });
      }
      updates.client = newClient;
      updates.customer = newClient;
    }

    // Client Mobile updates
    if (clientMobile !== undefined || customerMobile !== undefined) {
      const incomingMobile = clientMobile !== undefined ? clientMobile : customerMobile;
      const oldMobile = (existing.clientMobile || existing.customerMobile || '').trim();
      const newMobile = incomingMobile !== undefined ? String(incomingMobile).trim() : oldMobile;
      if (oldMobile !== newMobile) {
        changes.push({
          field: 'Mobile',
          oldValue: oldMobile || 'None',
          newValue: newMobile || 'None',
        });
      }
      updates.clientMobile = newMobile;
      updates.customerMobile = newMobile;
    }

    // Client Email updates
    if (clientEmail !== undefined || customerEmail !== undefined || email !== undefined) {
      const incomingEmail = clientEmail !== undefined ? clientEmail : customerEmail !== undefined ? customerEmail : email;
      const oldEmail = (existing.clientEmail || existing.customerEmail || existing.email || '').trim();
      const newEmail = incomingEmail !== undefined ? String(incomingEmail).trim().slice(0, 150) : oldEmail;
      if (newEmail && !EMAIL_REGEX.test(newEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (oldEmail !== newEmail) {
        changes.push({
          field: 'Email',
          oldValue: oldEmail || 'None',
          newValue: newEmail || 'None',
        });
      }
      updates.clientEmail = newEmail;
      updates.customerEmail = newEmail;
      updates.email = newEmail;
    }

    if (userType !== undefined) {
      updates.userType = 'client';
    }

    if (assignedToId !== undefined) {
      const requestedNorm =
        assignedToId === null ||
        assignedToId === '' ||
        assignedToId === 0 ||
        String(assignedToId).trim().toLowerCase() === 'unassigned'
          ? ''
          : String(assignedToId).trim();
      const existingNorm =
        existing.assignedToId === null || existing.assignedToId === undefined || existing.assignedToId === 0
          ? ''
          : String(existing.assignedToId).trim();

      if (requestedNorm !== existingNorm && req.user.role !== 'admin') {
        return res.status(403).json({
          error: 'Only administrators can reassign tickets directly. Use Transfer to hand off tickets.',
        });
      }

      if (!requestedNorm) {
        updates.assignedToId = null;
        updates.assignedTo = null;
        newAssignedTo = null;
        newIsAssigned = false;
      } else {
        const allUsers = await getAllUsers();
        const emp = allUsers.find(
          (u) => String(u.id) === String(assignedToId) && u.role === 'employee'
        );
        if (!emp) {
          return res.status(400).json({ error: 'Selected employee was not found.' });
        }
        updates.assignedToId = emp.id;
        updates.assignedTo = emp.name;
        newAssignedTo = emp.name;
        newIsAssigned = true;
      }

      if (newAssignedTo !== employeeName || newIsAssigned !== isAssigned) {
        changes.push({
          field: 'Assignment',
          oldValue: isAssigned
            ? `Assigned (${employeeName})`
            : 'Not Assigned (Unassigned)',
          newValue: newIsAssigned
            ? `Assigned (${newAssignedTo})`
            : 'Not Assigned (Unassigned)',
          oldAssigned: isAssigned,
          newAssigned: newIsAssigned,
        });
      }
    }

    if (category !== undefined) {
      const cleanedCategory = String(category || '').trim();
      if (!cleanedCategory) {
        return res.status(400).json({
          error: 'Category is required.',
        });
      }
      if (cleanedCategory.length > 75) {
        return res.status(400).json({
          error: 'Category cannot exceed 75 characters.',
        });
      }
      if (cleanedCategory !== existing.category) {
        changes.push({
          field: 'Category',
          oldValue: capitalize(existing.category || 'Custom'),
          newValue: capitalize(cleanedCategory),
        });
      }
      updates.category = cleanedCategory;
    }

    if (subject !== undefined) {
      const trimmedSubject = String(subject || '').trim();
      const oldSubject = (existing.subject || '').trim();
      if (oldSubject !== trimmedSubject) {
        changes.push({
          field: 'Subject',
          oldValue: oldSubject || 'None',
          newValue: trimmedSubject || 'None',
        });
      }
      updates.subject = trimmedSubject;
    }

    if (description !== undefined) {
      const trimmedDesc = String(description || '').trim();
      if (!trimmedDesc) {
        return res.status(400).json({
          error: 'Description cannot be empty.',
        });
      }
      if (trimmedDesc.length > 250) {
        return res.status(400).json({
          error: 'Description cannot exceed 250 characters.',
        });
      }
      const oldDesc = (existing.description || '').trim();
      if (oldDesc !== trimmedDesc) {
        changes.push({
          field: 'Description',
          oldValue: oldDesc || 'None',
          newValue: trimmedDesc || 'None',
        });
      }
      updates.description = trimmedDesc;
    }

    if (status !== undefined) {
      const normalizedPatchStatus = slugifyStatusValue(status);
      if (!(await isValidEntityStatusValue('ticket', normalizedPatchStatus, existing.status))) {
        return res.status(400).json({
          error: 'Invalid status.',
        });
      }

      if (
        req.user.role !== 'admin' &&
        !canEmployeeChangeTicketStatus(existing, req.user, normalizedPatchStatus)
      ) {
        return res.status(403).json({
          error: 'Only administrators can change the status of a resolved ticket.',
        });
      }

      newStatus = normalizedPatchStatus;
      if (normalizedPatchStatus !== existing.status) {
        changes.push({
          field: 'Status',
          oldValue: await getEntityStatusLabel('ticket', existing.status),
          newValue: await getEntityStatusLabel('ticket', normalizedPatchStatus),
        });
      }

      updates.status = normalizedPatchStatus;

      if (normalizedPatchStatus === 'resolved') {
        const resolvedAt = new Date().toISOString();
        const duration = calculateResolutionTime(existing.createdAt, resolvedAt);
        updates.resolvedAt = resolvedAt;
        updates.resolution = duration;
        updates.resolutionTime = duration;
        updates.resolvedBy = req.user.name || existing.assignedTo || 'Employee';
        updates.resolvedById = req.user.id;
      } else {
        updates.resolvedAt = null;
        updates.resolution = null;
        updates.resolutionTime = null;
        updates.resolvedBy = null;
        updates.resolvedById = null;
      }
    }

    if (priority !== undefined) {
      if (!['low', 'medium', 'high'].includes(priority)) {
        return res.status(400).json({
          error: 'Invalid priority.',
        });
      }

      newPriority = priority;
      if (priority !== existing.priority) {
        changes.push({
          field: 'Priority',
          oldValue: capitalize(existing.priority),
          newValue: capitalize(priority),
        });
      }

      updates.priority = priority;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: 'Provide a status, priority, or category to update.',
      });
    }

    const currentLogs = getOrSynthesizeLogs(existing);
    if (changes.length > 0) {
      const logEntry = createLogEntry({
        performedBy: req.user.name || 'User',
        performedByRole: req.user.role || 'user',
        action: changes.map((c) => `${c.field} Changed`).join(', '),
        priority: {
          old: oldPriority,
          new: newPriority,
        },
        status: {
          old: oldStatus,
          new: newStatus,
        },
        assignment: {
          old: employeeName,
          new: newAssignedTo,
          oldAssigned: isAssigned,
          newAssigned: newIsAssigned,
        },
        changes,
      });
      updates.logs = [...currentLogs, logEntry];
    }

    const nowIso = new Date().toISOString();
    let monitoringUpdates = {};
    if (updates.assignedToId !== undefined) {
      if (!updates.assignedToId) {
        monitoringUpdates = buildUnassignedResetFields();
      } else if (String(updates.assignedToId) !== String(existing.assignedToId || '')) {
        monitoringUpdates = {
          assignedEmployeeId: updates.assignedToId,
          ...buildAssignmentResetFields(nowIso),
        };
      }
    } else if (
      isTicketClosedOrResolved(existing.status) &&
      updates.status &&
      !isTicketClosedOrResolved(updates.status) &&
      (existing.assignedToId || existing.assignedEmployeeId)
    ) {
      monitoringUpdates = buildAssignmentResetFields(nowIso);
    } else if (req.user.role === 'employee' && isTicketAssignedToUser(existing, req.user)) {
      const actionLabel =
        updates.status !== undefined && updates.status !== existing.status
          ? `Changed status to ${formatStatus(updates.status)}`
          : changes.length > 0
          ? `Updated ${changes.map((c) => String(c.field || '').toLowerCase()).slice(0, 2).join(', ')}`
          : 'Updated ticket';
      monitoringUpdates = {
        ...(!existing.assignedAt
          ? { assignedAt: existing.lastTransferredAt || existing.createdAt || nowIso }
          : {}),
        ...buildEmployeeActionFields(actionLabel, nowIso),
      };
    }

    updates.updatedAt = nowIso;

    const updated = await updateTicket(req.params.id, {
      ...updates,
      ...monitoringUpdates,
    });

    let createdNotification = null;
    if (
      updates.assignedToId &&
      String(updates.assignedToId) !== String(existing.assignedToId)
    ) {
      try {
        createdNotification = addNotification({
          recipientId: updates.assignedToId,
          recipientName: updates.assignedTo,
          senderId: req.user.id,
          senderName: req.user.name || 'Admin User',
          ticketId: updated.id,
          ticketNumber: updated.ticketNumber || updated.id,
          ticketSubject: updated.subject || updated.category || 'Ticket',
          type: 'ticket_assigned',
        });
      } catch (notifErr) {
        console.error('Failed to create assignment notification on inline update:', notifErr);
      }
    }

    return res.json({
      message:
        changes.length > 0
          ? buildLogMessage(changes, 'Ticket Updated')
          : 'Ticket updated successfully.',
      ticket: getVisibleTicket(updated, req.user),
      notification: createdNotification,
    });
  } catch (error) {
    console.error('Update ticket error:', error);

    return res.status(500).json({
      error: 'Failed to update ticket.',
    });
  }
});

// --------------------------------------------------
// PUT /api/tickets/:id
// Edit all ticket details (admin and employee)
// --------------------------------------------------
router.put('/:id', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const existing = await findTicketById(req.params.id);
    if (!requireTicketAccess(existing, req.user, res)) return;

    const {
      subject, userType, client, customer, clientMobile, customerMobile,
      clientEmail, customerEmail, email,
      category, priority, description, assignedToId, status,
    } = req.body || {};

    if (typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({ error: 'Description is required.' });
    }
    if (description.trim().length > 250) {
      return res.status(400).json({ error: 'Description cannot exceed 250 characters.' });
    }
    if (!['low', 'medium', 'high'].includes(priority)) {
      return res.status(400).json({ error: 'Invalid priority.' });
    }
    const normalizedPutStatus = slugifyStatusValue(status || existing.status || 'open');

    const cleanedCategory = String(category || 'recharge').trim();
    if (!cleanedCategory) {
      return res.status(400).json({ error: 'Category is required.' });
    }
    if (cleanedCategory.length > 75) {
      return res.status(400).json({ error: 'Category cannot exceed 75 characters.' });
    }

    let employee = null;
    if (
      assignedToId !== undefined &&
      assignedToId !== null &&
      String(assignedToId).trim() !== ''
    ) {
      const allUsers = await getAllUsers();
      employee = allUsers.find(
        (user) =>
          String(user.id) === String(assignedToId) &&
          user.role === 'employee'
      );
      if (!employee) {
        return res.status(400).json({ error: 'Selected employee was not found.' });
      }
    }

    if (!(await isValidEntityStatusValue('ticket', normalizedPutStatus, existing.status))) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    if (
      req.user.role !== 'admin' &&
      !canEmployeeChangeTicketStatus(existing, req.user, normalizedPutStatus)
    ) {
      return res.status(403).json({
        error: 'Only administrators can change the status of a resolved ticket.',
      });
    }

    const requestedAssigneeNorm = employee ? String(employee.id) : '';
    const rawExistingAssigneeId =
      existing.assignedToId !== null &&
      existing.assignedToId !== undefined &&
      existing.assignedToId !== 0 &&
      String(existing.assignedToId) !== '0'
        ? existing.assignedToId
        : existing.assignedEmployeeId !== null &&
          existing.assignedEmployeeId !== undefined &&
          existing.assignedEmployeeId !== 0 &&
          String(existing.assignedEmployeeId) !== '0'
        ? existing.assignedEmployeeId
        : '';
    const existingAssigneeNorm = rawExistingAssigneeId ? String(rawExistingAssigneeId) : '';
    if (requestedAssigneeNorm !== existingAssigneeNorm && req.user.role !== 'admin') {
      return res.status(403).json({
        error: 'Only administrators can reassign tickets directly. Use Transfer to hand off tickets.',
      });
    }

    const oldPriority = existing.priority || 'medium';
    const newPriority = priority;
    const oldStatus = existing.status || 'open';
    const newStatus = normalizedPutStatus;

    const oldAssignedTo = existing.assignedTo || null;
    const oldIsAssigned = Boolean(existing.assignedTo || existing.assignedToId);
    const newAssignedTo = employee ? employee.name : null;
    const newIsAssigned = Boolean(employee);

    const changes = [];
    if (oldPriority !== newPriority) {
      changes.push({
        field: 'Priority',
        oldValue: capitalize(oldPriority),
        newValue: capitalize(newPriority),
      });
    }
    if (oldStatus !== newStatus) {
      changes.push({
        field: 'Status',
        oldValue: await getEntityStatusLabel('ticket', oldStatus),
        newValue: await getEntityStatusLabel('ticket', newStatus),
      });
    }
    if (oldAssignedTo !== newAssignedTo || oldIsAssigned !== newIsAssigned) {
      changes.push({
        field: 'Assignment',
        oldValue: oldIsAssigned
          ? `Assigned (${oldAssignedTo})`
          : 'Not Assigned (Unassigned)',
        newValue: newIsAssigned
          ? `Assigned (${newAssignedTo})`
          : 'Not Assigned (Unassigned)',
        oldAssigned: oldIsAssigned,
        newAssigned: newIsAssigned,
      });
    }
    if (existing.category !== cleanedCategory) {
      changes.push({
        field: 'Category',
        oldValue: capitalize(existing.category || 'Custom'),
        newValue: capitalize(cleanedCategory),
      });
    }
    const finalSubject = typeof subject === 'string' ? subject.trim() : (existing.subject || '');
    if ((existing.subject || '') !== finalSubject && finalSubject) {
      changes.push({
        field: 'Subject',
        oldValue: existing.subject || '',
        newValue: finalSubject,
      });
    }
    const oldDescription = (existing.description || '').trim();
    const newDescription = description.trim();
    if (oldDescription !== newDescription) {
      changes.push({
        field: 'Description',
        oldValue: oldDescription || 'None',
        newValue: newDescription || 'None',
      });
    }
    const incomingClient = client !== undefined ? client : customer;
    const oldClient = (existing.client || existing.customer || '').trim();
    const newClient = incomingClient !== undefined ? String(incomingClient).trim() : oldClient;
    if (oldClient !== newClient) {
      changes.push({
        field: 'Client',
        oldValue: oldClient || 'None',
        newValue: newClient || 'None',
      });
    }

    const incomingMobile = clientMobile !== undefined ? clientMobile : customerMobile;
    const oldMobile = (existing.clientMobile || existing.customerMobile || '').trim();
    const newMobile = incomingMobile !== undefined ? String(incomingMobile).trim() : oldMobile;
    if (oldMobile !== newMobile) {
      changes.push({
        field: 'Mobile',
        oldValue: oldMobile || 'None',
        newValue: newMobile || 'None',
      });
    }

    const incomingEmail = clientEmail !== undefined ? clientEmail : customerEmail !== undefined ? customerEmail : email;
    const oldEmail = (existing.clientEmail || existing.customerEmail || existing.email || '').trim();
    const newEmail = incomingEmail !== undefined ? String(incomingEmail).trim().slice(0, 150) : oldEmail;
    if (newEmail && !EMAIL_REGEX.test(newEmail)) {
      return res.status(400).json({ error: 'Please enter a valid client email address.' });
    }
    if (oldEmail !== newEmail) {
      changes.push({
        field: 'Email',
        oldValue: oldEmail || 'None',
        newValue: newEmail || 'None',
      });
    }

    const currentLogs = getOrSynthesizeLogs(existing);
    let updatedLogs = currentLogs;
    if (changes.length > 0) {
      const logEntry = createLogEntry({
        performedBy: req.user.name || 'User',
        performedByRole: req.user.role || 'user',
        action: changes.map((c) => `${c.field} Changed`).join(', '),
        priority: {
          old: oldPriority,
          new: newPriority,
        },
        status: {
          old: oldStatus,
          new: newStatus,
        },
        assignment: {
          old: oldAssignedTo,
          new: newAssignedTo,
          oldAssigned: oldIsAssigned,
          newAssigned: newIsAssigned,
        },
        changes,
      });
      updatedLogs = [...currentLogs, logEntry];
    }

    let resolvedAt = existing?.resolvedAt || null;
    let resolution = existing?.resolution || null;
    let resolvedBy = existing?.resolvedBy || null;
    let resolvedById = existing?.resolvedById || null;

    if (normalizedPutStatus === 'resolved') {
      if (!resolvedAt) {
        resolvedAt = new Date().toISOString();
        resolution = calculateResolutionTime(existing?.createdAt, resolvedAt);
        resolvedBy = employee ? employee.name : (existing?.assignedTo || req.user.name);
        resolvedById = employee ? employee.id : (existing?.assignedToId || req.user.id);
      }
    } else {
      resolvedAt = null;
      resolution = null;
      resolvedBy = null;
      resolvedById = null;
    }

    const nowIso = new Date().toISOString();
    let putMonitoringUpdates = {};
    if (!employee) {
      putMonitoringUpdates = buildUnassignedResetFields();
    } else if (String(employee.id) !== String(existing.assignedToId || '')) {
      putMonitoringUpdates = {
        assignedEmployeeId: employee.id,
        ...buildAssignmentResetFields(nowIso),
      };
    } else if (
      isTicketClosedOrResolved(existing.status) &&
      !isTicketClosedOrResolved(normalizedPutStatus)
    ) {
      putMonitoringUpdates = buildAssignmentResetFields(nowIso);
    } else if (req.user.role === 'employee' && isTicketAssignedToUser(existing, req.user)) {
      const actionLabel =
        existing.status !== normalizedPutStatus
          ? `Changed status to ${formatStatus(normalizedPutStatus)}`
          : 'Updated ticket information';
      putMonitoringUpdates = {
        ...(!existing.assignedAt
          ? { assignedAt: existing.lastTransferredAt || existing.createdAt || nowIso }
          : {}),
        ...buildEmployeeActionFields(actionLabel, nowIso),
      };
    }

    const updated = await updateTicket(req.params.id, {
      subject: typeof subject === 'string' ? subject.trim() : (existing.subject || ''),
      userType,
      client: newClient,
      customer: newClient,
      clientMobile: newMobile,
      customerMobile: newMobile,
      clientEmail: newEmail,
      customerEmail: newEmail,
      email: newEmail,
      category: cleanedCategory,
      priority,
      description: description.trim(),
      assignedToId: employee ? employee.id : null,
      assignedTo: employee ? employee.name : null,
      status: normalizedPutStatus,
      resolvedAt,
      resolution,
      resolutionTime: resolution,
      resolvedBy,
      resolvedById,
      ...putMonitoringUpdates,
      logs: updatedLogs,
      updatedAt: nowIso,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }

    let createdNotification = null;
    if (employee && String(employee.id) !== String(existing.assignedToId)) {
      try {
        createdNotification = addNotification({
          recipientId: employee.id,
          recipientName: employee.name,
          senderId: req.user.id,
          senderName: req.user.name || 'Admin User',
          ticketId: updated.id,
          ticketNumber: updated.ticketNumber || updated.id,
          ticketSubject: updated.subject || updated.category || 'Ticket',
          type: 'ticket_assigned',
        });
      } catch (notifErr) {
        console.error('Failed to create assignment notification on ticket edit:', notifErr);
      }
    }

    return res.json({
      message:
        changes.length > 0
          ? buildLogMessage(changes, 'Ticket Updated')
          : 'Ticket updated successfully.',
      ticket: getVisibleTicket(updated, req.user),
      notification: createdNotification,
    });
  } catch (error) {
    console.error('Update ticket error:', error);
    return res.status(500).json({ error: 'Failed to update ticket.' });
  }
});

// --------------------------------------------------
// GET /api/tickets/:id
// Get single ticket by ID
// --------------------------------------------------

router.get('/:id', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    let ticket = await findTicketById(req.params.id);
    if (!requireTicketView(ticket, req.user, res)) return;

    const isBackgroundPoll = String(req.query?.background || '') === '1';
    if (!isBackgroundPoll) {
      ticket = await recordEmployeeTicketAction(ticket, req.user, 'Opened ticket details');
    }

    const [logs, comments, tracking] = await Promise.all([
      Promise.resolve(getVisibleTicketLogs(ticket, req.user)),
      getCommentsByTicketId(ticket.id, { includeInternal: req.user.role === 'admin' }),
      getTicketTrackingStatus(ticket.id),
    ]);
    return res.json({
      ticket: { ...ticket, logs, comments, tracking },
    });
  } catch (error) {
    console.error('Get single ticket error:', error);
    return res.status(500).json({ error: 'Failed to fetch ticket.' });
  }
});

// --------------------------------------------------
// GET /api/tickets/:id/logs
// Get ticket logs / audit history
// --------------------------------------------------

router.get('/:id/logs', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    let ticket = await findTicketById(req.params.id);
    if (!requireTicketView(ticket, req.user, res)) return;

    const isBackgroundPoll = String(req.query?.background || '') === '1';
    if (!isBackgroundPoll) {
      ticket = await recordEmployeeTicketAction(ticket, req.user, 'Viewed ticket details & logs');
    }

    const allLogs = getOrSynthesizeLogs(ticket);

    // If reconciled logs have added missing entries, persist to store
    if (!ticket.logs || ticket.logs.length !== allLogs.length) {
      await updateTicket(ticket.id, { logs: allLogs });
    }
    const [logs, comments] = await Promise.all([
      Promise.resolve(
        req.user.role === 'admin' ? allLogs : filterInternalNoteLogs(allLogs)
      ),
      getCommentsByTicketId(ticket.id, {
        includeInternal: req.user.role === 'admin',
      }),
    ]);

    return res.json({
      ticketId: ticket.id,
      ticket: { ...ticket, logs, comments },
      logs,
      comments,
    });
  } catch (error) {
    console.error('Get ticket logs error:', error);
    return res.status(500).json({ error: 'Failed to fetch ticket logs.' });
  }
});


// --------------------------------------------------
// GET /api/tickets/:id/comments
// List comments on a ticket (admin and employee)
// --------------------------------------------------

router.get('/:id/comments', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const ticket = await findTicketById(req.params.id);
    if (!requireTicketView(ticket, req.user, res)) return;
    const comments = await getCommentsByTicketId(ticket.id, {
      includeInternal: req.user.role === 'admin',
    });
    return res.json({ ticketId: ticket.id, comments });
  } catch (error) {
    console.error('Get ticket comments error:', error);
    return res.status(500).json({ error: 'Failed to load ticket comments.' });
  }
});

// --------------------------------------------------
// POST /api/tickets/:id/comments
// Add a staff comment (admin and employee)
// --------------------------------------------------

router.post('/:id/comments', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const ticket = await findTicketById(req.params.id);
    if (!requireTicketAccess(ticket, req.user, res)) return;

    const rawBody =
      typeof req.body?.comment === 'string'
        ? req.body.comment
        : typeof req.body?.message === 'string'
        ? req.body.message
        : '';
    const cleanBody = rawBody.trim();
    if (!cleanBody) {
      return res.status(400).json({ error: 'Comment cannot be empty.' });
    }
    if (cleanBody.length > 1000) {
      return res.status(400).json({ error: 'Comment cannot exceed 1000 characters.' });
    }

    const authorRole = req.user?.role === 'admin' ? 'admin' : 'employee';
    const authorName = req.user?.name || (authorRole === 'admin' ? 'Admin' : 'Support Staff');
    if (req.body?.isInternal !== undefined && typeof req.body.isInternal !== 'boolean') {
      return res.status(400).json({ error: 'Internal comment flag must be a boolean.' });
    }
    const isInternal = req.body?.isInternal === true;
    if (isInternal && authorRole !== 'admin') {
      return res.status(403).json({ error: 'Only administrators can add internal notes.' });
    }

    const comment = await addTicketComment({
      ticketId: ticket.id,
      authorName,
      authorRole,
      authorId: req.user?.id ?? null,
      body: cleanBody,
      isInternal,
      source: 'dashboard',
    });

    const existingLogs = Array.isArray(ticket.logs) ? ticket.logs : [];
    const nextLogs = [
      ...existingLogs,
      createLogEntry({
        performedBy: authorName,
        performedByRole: authorRole,
        action: isInternal ? 'Internal Note' : 'Staff Comment',
        message: `${authorName} added ${isInternal ? 'a private internal note' : 'a comment'} on ticket: "${cleanBody}"`,
        changes: [
          {
            field: isInternal ? 'Internal Note' : 'Comment',
            oldValue: 'None',
            newValue: cleanBody,
          },
        ],
      }),
    ];

    const employeeCommentMonitoring =
      req.user?.role === 'employee' && isTicketAssignedToUser(ticket, req.user)
        ? {
            ...(!ticket.assignedAt
              ? { assignedAt: ticket.lastTransferredAt || ticket.createdAt || comment.createdAt }
              : {}),
            ...buildEmployeeActionFields('Added comment', comment.createdAt),
          }
        : {};

    await updateTicket(ticket.id, {
      ...employeeCommentMonitoring,
      logs: nextLogs,
      updatedAt: comment.createdAt,
    });

    return res.status(201).json({
      message: 'Comment added successfully.',
      comment,
    });
  } catch (error) {
    console.error('Add staff ticket comment error:', error);
    return res.status(500).json({ error: 'Failed to add comment.' });
  }
});

// --------------------------------------------------
// GET /api/tickets/:id/tracking
// Get non-secret tracking link status for a ticket
// --------------------------------------------------

router.get('/:id/tracking', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const ticket = await findTicketById(req.params.id);
    if (!requireTicketView(ticket, req.user, res)) return;
    const tracking = await getTicketTrackingStatus(ticket.id);
    return res.json({ ticketId: ticket.id, tracking });
  } catch (error) {
    console.error('Get ticket tracking status error:', error);
    return res.status(500).json({ error: 'Failed to load tracking status.' });
  }
});

// --------------------------------------------------
// POST /api/tickets/:id/tracking/revoke
// Revoke active tracking link(s) for a ticket
// --------------------------------------------------

router.post('/:id/tracking/revoke', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const ticket = await findTicketById(req.params.id);
    if (!requireTicketAccess(ticket, req.user, res)) return;
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Revoked by support team.';
    await revokeTicketTrackingTokens(ticket.id, {
      revokedBy: req.user?.name || 'Admin',
      reason,
    });
    if (req.user?.role === 'employee' && isTicketAssignedToUser(ticket, req.user)) {
      await recordEmployeeTicketAction(ticket, req.user, 'Revoked tracking link');
    }
    const tracking = await getTicketTrackingStatus(ticket.id);
    return res.json({
      message: 'Tracking link revoked successfully.',
      tracking,
    });
  } catch (error) {
    console.error('Revoke ticket tracking error:', error);
    return res.status(500).json({ error: 'Failed to revoke tracking link.' });
  }
});

// --------------------------------------------------
// POST /api/tickets/:id/tracking/regenerate
// Revoke existing tokens and issue a fresh 48-char tracking code
// --------------------------------------------------

router.post('/:id/tracking/regenerate', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const ticket = await findTicketById(req.params.id);
    if (!requireTicketAccess(ticket, req.user, res)) return;

    const { secretCode, tokenRecord } = await issueTrackingToken(ticket.id, {
      createdBy: req.user?.name || 'Admin',
      revokeExisting: true,
    });
    if (req.user?.role === 'employee' && isTicketAssignedToUser(ticket, req.user)) {
      await recordEmployeeTicketAction(ticket, req.user, 'Regenerated tracking link');
    }
    const tracking = await getTicketTrackingStatus(ticket.id);

    const originHeader = String(req.headers?.origin || '').trim().replace(/\/+$/, '');
    const baseUrl =
      /^https?:\/\//i.test(String(process.env.PUBLIC_APP_URL || '').trim())
        ? String(process.env.PUBLIC_APP_URL).trim().replace(/\/+$/, '')
        : /^https?:\/\//i.test(originHeader)
        ? originHeader
        : 'http://localhost:5173';
    const trackingPath = `/track-ticket/${secretCode}`;
    const trackingUrl = `${baseUrl}${trackingPath}`;
    const recipientEmail = String(
      ticket.clientEmail || ticket.customerEmail || ticket.email || ''
    ).trim();
    const recipientName = String(ticket.client || ticket.customer || ticket.createdBy || 'Client').trim();
    let emailDelivery;

    try {
      const notification = await dispatchEventNotification({
        eventKey: 'ticket_tracking_link_regenerated',
        recipient: {
          name: recipientName,
          email: recipientEmail,
        },
        data: {
          name: recipientName,
          email: recipientEmail,
          ticketId: ticket.id,
          subject: ticket.subject || '',
          trackingUrl,
        },
        triggeredBy: req.user?.name || 'Admin',
        channels: ['email'],
      });
      emailDelivery = notification.results?.email || {
        status: 'failed',
        error: notification.error || 'Email delivery status is unavailable.',
      };
    } catch (emailError) {
      console.error('Tracking link email dispatch error:', emailError);
      emailDelivery = {
        status: 'failed',
        error: 'The link was generated, but the client email could not be sent.',
      };
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({
      message: 'New tracking link generated successfully.',
      secretCode,
      trackingPath,
      trackingUrl,
      trackingExpiresAt: tokenRecord.expiresAt,
      tracking,
      emailDelivery,
    });
  } catch (error) {
    console.error('Regenerate ticket tracking error:', error);
    return res.status(500).json({ error: 'Failed to generate tracking link.' });
  }
});

// --------------------------------------------------
// DELETE /api/tickets/:id
// Delete a ticket (admin and employee)
// --------------------------------------------------

router.delete('/:id', authenticate, async (req, res) => {
  try {
    if (!isSafeStringId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }
    const existing = await findTicketById(req.params.id);
    if (!requireTicketDeleteAccess(existing, req.user, res)) return;

    const deletedTicket = await deleteTicket(req.params.id);

    if (!deletedTicket) {
      return res.status(404).json({
        error: 'Ticket not found.',
      });
    }

    await revokeTicketTrackingTokens(req.params.id, {
      revokedBy: req.user?.name || 'Staff',
      reason: 'Ticket deleted.',
    });
    await clearTicketInactivityAlertHistory(req.params.id);

    return res.json({
      message: 'Ticket deleted successfully.',
      ticket: getVisibleTicket(deletedTicket, req.user),
    });
  } catch (error) {
    console.error('Delete ticket error:', error);

    return res.status(500).json({
      error: 'Failed to delete ticket.',
    });
  }
});

export default router;
