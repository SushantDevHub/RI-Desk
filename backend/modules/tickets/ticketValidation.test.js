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
