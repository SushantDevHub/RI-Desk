import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAskEmailBody,
  buildAskWhatsAppMessage,
  resolveMessageAndWorkLeft,
  resolveAssignedTicketEmployee,
} from './askMessage.js';

const BASE_TICKET = {
  id: 'TKT-1003',
  category: 'recharge',
  priority: 'medium',
  status: 'in-progress',
  assignedTo: 'Devop Web',
  description: 'Transaction pending at gateway',
};

const BASE_CLIENT = {
  clientName: 'Sushant Kumar',
  clientMobile: '6207232311',
  clientEmail: 'client@example.com',
  deskLink: 'http://localhost:5173/tickets?ticket=TKT-1003',
};

test('resolveMessageAndWorkLeft trims values and deduplicates identical content', () => {
  assert.deepEqual(
    resolveMessageAndWorkLeft('  Check UTR  ', 'Check UTR\n'),
    {
      trimmedMessage: 'Check UTR',
      trimmedWorkLeft: 'Check UTR',
      showMessage: true,
      showWorkLeft: false,
    }
  );

  assert.deepEqual(
    resolveMessageAndWorkLeft('Call client', '  Check UTR  '),
    {
      trimmedMessage: 'Call client',
      trimmedWorkLeft: 'Check UTR',
      showMessage: true,
      showWorkLeft: true,
    }
  );

  assert.deepEqual(
    resolveMessageAndWorkLeft('   ', '  Pending refund  '),
    {
      trimmedMessage: '',
      trimmedWorkLeft: 'Pending refund',
      showMessage: false,
      showWorkLeft: true,
    }
  );

  assert.deepEqual(
    resolveMessageAndWorkLeft('Need log check', '   '),
    {
      trimmedMessage: 'Need log check',
      trimmedWorkLeft: '',
      showMessage: true,
      showWorkLeft: false,
    }
  );
});

test('Ask Employee (Instruction) and Ask Admin (Query) omit Work Left when trimmed text matches', () => {
  const ticket = { ...BASE_TICKET, transferNotes: '  Follow up with bank   ' };

  const adminToEmpEmail = buildAskEmailBody({
    recipientName: 'Test1',
    messageHeading: 'Instruction',
    messageText: 'Follow up with bank',
    senderName: 'Admin',
    signatureLine: 'RI-Desk Administrator',
    ticket,
    ...BASE_CLIENT,
  });

  assert.match(adminToEmpEmail, /Instruction:\nFollow up with bank/);
  assert.doesNotMatch(adminToEmpEmail, /Work Left:/);
  assert.equal(adminToEmpEmail.match(/Follow up with bank/g)?.length, 1);
  assert.match(adminToEmpEmail, /• Ticket ID: #TKT-1003/);
  assert.match(adminToEmpEmail, /• Status: In Progress/);
  assert.match(adminToEmpEmail, /Open in RI-Desk:\nhttp:\/\/localhost:5173\/tickets\?ticket=TKT-1003/);
  assert.match(adminToEmpEmail, /Best regards,\nAdmin\nRI-Desk Administrator/);

  const empToAdminEmail = buildAskEmailBody({
    recipientName: 'Admin',
    messageHeading: 'Query',
    messageText: '  Follow up with bank ',
    senderName: 'Test1',
    signatureLine: 'RI-Desk Support Team',
    ticket,
    ...BASE_CLIENT,
  });

  assert.match(empToAdminEmail, /Query:\nFollow up with bank/);
  assert.doesNotMatch(empToAdminEmail, /Work Left:/);
  assert.equal(empToAdminEmail.match(/Follow up with bank/g)?.length, 1);
  assert.match(empToAdminEmail, /Best regards,\nTest1\nRI-Desk Support Team/);

  const empToAdminWa = buildAskWhatsAppMessage({
    recipientName: 'Admin',
    senderLabel: 'Test1 (Employee)',
    messageHeading: 'Query',
    messageText: '  Follow up with bank  ',
    ticket,
    ...BASE_CLIENT,
  });

  assert.match(empToAdminWa, /\*RI-Desk Support — Ticket #TKT-1003\*/);
  assert.match(empToAdminWa, /\*Query:\*\nFollow up with bank/);
  assert.doesNotMatch(empToAdminWa, /Work Left/);
  assert.equal(empToAdminWa.match(/Follow up with bank/g)?.length, 1);
  assert.match(empToAdminWa, /_Sent by Test1 \(Employee\) via RI-Desk_/);
});

test('Email and WhatsApp display both Query/Instruction and Work Left cleanly when they differ', () => {
  const ticket = { ...BASE_TICKET, transferNotes: 'Verify operator callback' };

  const email = buildAskEmailBody({
    recipientName: 'Admin',
    messageHeading: 'Query',
    messageText: 'Client says amount was debited twice.',
    senderName: 'Test1',
    signatureLine: 'RI-Desk Support Team',
    ticket,
    ...BASE_CLIENT,
  });

  assert.match(email, /Query:\nClient says amount was debited twice\./);
  assert.match(email, /• Assigned To: Devop Web\n• Work Left: Verify operator callback\n• Description:/);

  const whatsapp = buildAskWhatsAppMessage({
    recipientName: 'Test1',
    senderLabel: 'Admin (Admin)',
    messageHeading: 'Instruction',
    messageText: 'Check gateway log first.',
    ticket,
    ...BASE_CLIENT,
  });

  assert.match(whatsapp, /\*Instruction:\*\nCheck gateway log first\./);
  assert.match(whatsapp, /• \*Work Left:\* Verify operator callback/);
});

test('Email renders only available field when Query/Instruction or Work Left is empty', () => {
  const ticketWithWorkLeft = { ...BASE_TICKET, transferNotes: '  Pending UTR check  ' };
  const emailOnlyWorkLeft = buildAskEmailBody({
    recipientName: 'Admin',
    messageHeading: 'Query',
    messageText: '   ',
    senderName: 'Test1',
    signatureLine: 'RI-Desk Support Team',
    ticket: ticketWithWorkLeft,
    ...BASE_CLIENT,
  });
  assert.doesNotMatch(emailOnlyWorkLeft, /Query:/);
  assert.match(emailOnlyWorkLeft, /• Work Left: Pending UTR check/);
  assert.match(emailOnlyWorkLeft, /^Hello Admin,\n\nTicket Details\n/);

  const ticketWithoutWorkLeft = { ...BASE_TICKET, transferNotes: '   ' };
  const emailOnlyQuery = buildAskEmailBody({
    recipientName: 'Admin',
    messageHeading: 'Query',
    messageText: '  Please approve refund  ',
    senderName: 'Test1',
    signatureLine: 'RI-Desk Support Team',
    ticket: ticketWithoutWorkLeft,
    ...BASE_CLIENT,
  });
  assert.match(emailOnlyQuery, /Query:\nPlease approve refund/);
  assert.doesNotMatch(emailOnlyQuery, /Work Left:/);
});

test('resolveAssignedTicketEmployee detects assigned tickets automatically and handles unassigned tickets', () => {
  const employees = [
    { id: 2, name: 'Test1', mobileNumber: '6207232311', email: 'test1@example.com' },
    { id: 4, name: 'Devop Web', mobileNumber: '1234567890', email: 'devop@example.com' },
  ];

  // Assigned by assignedToId
  const byId = resolveAssignedTicketEmployee(
    { id: 'TKT-1003', assignedToId: 4, assignedTo: 'Devop Web' },
    employees
  );
  assert.equal(byId.isAssigned, true);
  assert.equal(byId.employee?.id, 4);
  assert.equal(byId.assignedName, 'Devop Web');

  // Assigned by assignedEmployeeId only
  const byEmpId = resolveAssignedTicketEmployee(
    { id: 'TKT-1004', assignedEmployeeId: '2' },
    employees
  );
  assert.equal(byEmpId.isAssigned, true);
  assert.equal(byEmpId.employee?.id, 2);
  assert.equal(byEmpId.assignedName, 'Test1');

  // Assigned by name fallback (case-insensitive)
  const byName = resolveAssignedTicketEmployee(
    { id: 'TKT-1005', assignedTo: 'devop web' },
    employees
  );
  assert.equal(byName.isAssigned, true);
  assert.equal(byName.employee?.id, 4);

  // Unassigned markers ('0', null, 'Unassigned') are treated as unassigned
  const unassigned = resolveAssignedTicketEmployee(
    { id: 'TKT-1006', assignedToId: '0', assignedTo: 'Unassigned' },
    employees
  );
  assert.equal(unassigned.isAssigned, false);
  assert.equal(unassigned.employee, null);
});
