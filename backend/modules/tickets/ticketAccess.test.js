import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canAccessTicket,
  canEmployeeChangeTicketStatus,
  canEmployeeDeleteTicket,
  canEmployeeEditTicketFields,
  canViewTicket,
  filterInternalNoteLogs,
  isTicketAssignedToUser,
} from './ticketAccess.js';

test('admins can access any ticket', () => {
  assert.equal(canAccessTicket({ assignedToId: 7 }, { id: 2, role: 'admin' }), true);
});

test('employees can access tickets assigned to them or created by them', () => {
  const employee = { id: 7, role: 'employee' };

  assert.equal(isTicketAssignedToUser({ assignedToId: '7' }, employee), true);
  assert.equal(isTicketAssignedToUser({ assignedEmployeeId: 7 }, employee), true);
  assert.equal(canAccessTicket({ createdById: '7' }, employee), true);
  assert.equal(canAccessTicket({ assignedToId: 9 }, employee), false);
});

test('employees can view unassigned tickets but cannot access them for actions', () => {
  const employee = { id: 7, role: 'employee' };
  const unassignedTicket = { assignedTo: null, assignedToId: null };

  assert.equal(canViewTicket(unassignedTicket, employee), true);
  assert.equal(canAccessTicket(unassignedTicket, employee), false);
  assert.equal(canViewTicket({ assignedToId: 9 }, employee), false);
});

test('employees can update category, priority, and status on tickets they can view only', () => {
  const employee = { id: 7, role: 'employee' };
  const unassignedTicket = { assignedTo: null, assignedToId: null };

  assert.equal(canEmployeeEditTicketFields(unassignedTicket, employee, {
    category: 'Support',
    priority: 'high',
    status: 'resolved',
  }), true);
  assert.equal(canEmployeeEditTicketFields(unassignedTicket, employee, {
    assignedToId: 8,
  }), false);
  assert.equal(canEmployeeEditTicketFields(unassignedTicket, employee, {
    category: 'Support',
    description: 'Changed description',
  }), false);
  assert.equal(canEmployeeEditTicketFields({ assignedToId: 9 }, employee, {
    status: 'resolved',
  }), false);
});

test('employees can delete unassigned tickets they can view, but not tickets assigned to others', () => {
  const employee = { id: 7, role: 'employee' };

  assert.equal(canEmployeeDeleteTicket({ assignedToId: null }, employee), true);
  assert.equal(canEmployeeDeleteTicket({ assignedToId: 7 }, employee), false);
  assert.equal(canEmployeeDeleteTicket({ assignedToId: 9 }, employee), false);
});

test('employees may resolve tickets but cannot change status afterward', () => {
  const employee = { id: 7, role: 'employee' };
  const resolvedTicket = { status: 'resolved' };

  assert.equal(canEmployeeChangeTicketStatus({ status: 'open' }, employee, 'resolved'), true);
  assert.equal(canEmployeeChangeTicketStatus(resolvedTicket, employee, 'resolved'), true);
  assert.equal(canEmployeeChangeTicketStatus(resolvedTicket, employee, 'open'), false);
});

test('internal-note logs are excluded from employee-visible logs', () => {
  const publicLog = { action: 'Ticket Updated' };
  const internalLog = { action: 'Internal Note' };
  const legacyInternalLog = {
    action: 'Ticket Updated',
    changes: [{ field: 'Internal Note' }],
  };

  assert.deepEqual(filterInternalNoteLogs([publicLog, internalLog, legacyInternalLog]), [
    publicLog,
  ]);
});
