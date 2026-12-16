import assert from 'node:assert/strict';
import test from 'node:test';

import {
  findActiveCategoryByName,
  validateRaiseTicket,
} from './ticketValidation.js';

const validPayload = {
  name: 'Test Client',
  mobileNumber: '9876543210',
  email: 'client@example.com',
  category: 'Payment Help',
  subject: 'Payment issue',
  description: 'Please help with this payment.',
};

test('active categories match by name without case sensitivity', () => {
  const categories = [
    { name: 'Payment Help', status: 'active' },
    { name: 'Archived', status: 'inactive' },
  ];

  assert.equal(findActiveCategoryByName(categories, ' payment HELP ')?.name, 'Payment Help');
  assert.equal(findActiveCategoryByName(categories, 'Archived'), null);
  assert.equal(findActiveCategoryByName(categories, 'Unknown'), null);
});

test('transaction-like names do not require details unless the master flags them', () => {
  const result = validateRaiseTicket(validPayload, {
    name: 'Payment Help',
    isTransaction: false,
  });

  assert.equal(result.isValid, true);
  assert.equal(result.data.category, 'Payment Help');
  assert.equal(result.data.providerName, null);
});

test('transaction master categories require transaction ID and amount but not provider', () => {
  const categoryMaster = { name: 'Account Support', isTransaction: true };
  const missingDetails = validateRaiseTicket(validPayload, categoryMaster);
  assert.equal(missingDetails.errors.transactionId, 'Transaction ID / UTR is required for transaction issues.');
  assert.ok(missingDetails.errors.amount);

  const complete = validateRaiseTicket(
    { ...validPayload, transactionId: 'TXN-100', amount: 125 },
    categoryMaster
  );
  assert.equal(complete.isValid, true);
  assert.equal(complete.data.providerName, null);
  assert.equal(complete.data.operator, null);
});

test('subject and screenshot may be omitted on public raise ticket submissions', () => {
  const { subject, ...withoutSubject } = validPayload;
  assert.ok(subject);
  const result = validateRaiseTicket(withoutSubject, {
    name: 'Payment Help',
    isTransaction: false,
  });

  assert.equal(result.isValid, true);
  assert.equal(result.data.subject, 'Please help with this payment.');
  assert.equal(result.data.screenshot, null);
});

test('companyName is trimmed and validated when provided', () => {
  const validWithCompany = validateRaiseTicket(
    { ...validPayload, companyName: '  Acme Infotech  ' },
    { name: 'Payment Help', isTransaction: false }
  );
  assert.equal(validWithCompany.isValid, true);
  assert.equal(validWithCompany.data.companyName, 'Acme Infotech');

  const shortCompany = validateRaiseTicket(
    { ...validPayload, companyName: 'A' },
    { name: 'Payment Help', isTransaction: false }
  );
  assert.equal(shortCompany.isValid, false);
  assert.equal(
    shortCompany.errors.companyName,
    'Company name must be between 2 and 150 characters.'
  );
});
