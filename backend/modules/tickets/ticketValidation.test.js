import assert from 'node:assert/strict';
import test from 'node:test';

import {
  findActiveCategoryByName,
  validateRaiseTicket,
} from './ticketValidation.js';
import { raiseTicketController } from './ticketController.js';
import { raiseNewTicket } from './ticketService.js';

const mockCategories = [
  { name: 'Payment Help', status: 'active', isTransaction: false },
  { name: 'Recharge', status: 'active', isTransaction: true },
  { name: 'Archived', status: 'inactive', isTransaction: false },
];

const mockClient = {
  id: 'CLI-1042',
  clientCode: 'CL284',
  name: 'Rohan Traders',
  companyName: 'Rohan FinTech Pvt Ltd',
  mobileNumber: '9876543210',
  email: 'rohan@example.com',
  status: 'active',
};

test('active categories match by name without case sensitivity', () => {
  assert.equal(findActiveCategoryByName(mockCategories, ' payment HELP ')?.name, 'Payment Help');
  assert.equal(findActiveCategoryByName(mockCategories, 'Archived'), null);
  assert.equal(findActiveCategoryByName(mockCategories, 'Unknown'), null);
});

test('validateRaiseTicket requires ONLY clientCode, category, and description (5-250 chars)', () => {
  const missingAll = validateRaiseTicket({}, null);
  assert.equal(missingAll.isValid, false);
  assert.equal(missingAll.errors.clientCode, 'Client Code is required.');
  assert.equal(missingAll.errors.category, 'Please select a category.');
  assert.equal(missingAll.errors.description, 'Description is required.');

  const shortDesc = validateRaiseTicket(
    { clientCode: 'CL284', category: 'Payment Help', description: 'Hi' },
    mockCategories[0]
  );
  assert.equal(shortDesc.isValid, false);
  assert.equal(shortDesc.errors.description, 'Description must be at least 5 characters.');

  const validMinimal = validateRaiseTicket(
    {
      clientCode: '  CL284 ',
      category: 'Payment Help',
      description: 'Settlement pending since yesterday.',
    },
    mockCategories[0]
  );
  assert.equal(validMinimal.isValid, true);
  assert.equal(validMinimal.data.clientCode, 'CL284');
  assert.equal(validMinimal.data.category, 'Payment Help');
  assert.equal(validMinimal.data.priority, 'medium');
  assert.equal(validMinimal.data.status, 'open');
  assert.equal(validMinimal.data.subject, 'Settlement pending since yesterday.');
});

test('validateRaiseTicket allows transaction categories with only the 3 simplified fields', () => {
  const result = validateRaiseTicket(
    {
      clientCode: 'CL284',
      category: 'Recharge',
      description: 'Prepaid recharge failed on API.',
    },
    mockCategories[1]
  );

  assert.equal(result.isValid, true);
  assert.equal(result.data.category, 'Recharge');
  assert.equal(result.data.priority, 'medium');
  assert.equal(result.data.status, 'open');
});

test('raiseTicketController validates Client Code against clients store and auto-associates client with medium/open defaults', async () => {
  function createMockRes() {
    return {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) {
        this.headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
  }

  let savedTicketRecord = null;
  let notifiedPayload = null;
  let emittedTicket = null;

  const controllerDeps = {
    getAllCategories: async () => mockCategories,
    findClientByCode: async (code) =>
      String(code || '').trim().toLowerCase() === 'cl284' ? mockClient : null,
    raiseNewTicket: (payload) =>
      raiseNewTicket(payload, {
        deps: {
          getStatusesByEntity: async () => [{ value: 'open', label: 'Open' }],
          addTicketWithSequentialId: async (builder) => {
            savedTicketRecord = builder('TKT-2050');
            return savedTicketRecord;
          },
          syncClientsWithTickets: () => {},
          dispatchEventNotification: async (opts) => {
            notifiedPayload = opts;
            return { ok: true, results: { email: { status: 'sent' } } };
          },
          emitTicketCreated: async (ticket) => {
            emittedTicket = ticket;
          },
        },
      }),
  };

  // Unregistered Client Code rejected with 400
  const unknownRes = createMockRes();
  await raiseTicketController(
    {
      body: {
        clientCode: 'CL-UNKNOWN',
        category: 'Recharge',
        description: 'Need help with API callback.',
      },
    },
    unknownRes,
    { deps: controllerDeps }
  );
  assert.equal(unknownRes.statusCode, 400);
  assert.equal(unknownRes.body.success, false);
  assert.ok(unknownRes.body.errors.clientCode);

  // Registered Client Code succeeds (case-insensitive), keeps optional providerName, and associates client metadata
  const okRes = createMockRes();
  await raiseTicketController(
    {
      body: {
        clientCode: 'cl284',
        category: 'Recharge',
        providerName: 'Jio',
        description: 'Recharge webhook response delayed.',
      },
    },
    okRes,
    { deps: controllerDeps }
  );
  assert.equal(okRes.statusCode, 201);
  assert.equal(okRes.body.success, true);
  assert.equal(okRes.body.ticketId, 'TKT-2050');

  assert.equal(savedTicketRecord.clientCode, 'CL284');
  assert.equal(savedTicketRecord.clientId, 'CLI-1042');
  assert.equal(savedTicketRecord.companyName, 'Rohan FinTech Pvt Ltd');
  assert.equal(savedTicketRecord.client, 'Rohan Traders');
  assert.equal(savedTicketRecord.clientMobile, '9876543210');
  assert.equal(savedTicketRecord.clientEmail, 'rohan@example.com');
  assert.equal(savedTicketRecord.providerName, 'Jio');
  assert.equal(savedTicketRecord.operator, 'Jio');
  assert.equal(savedTicketRecord.priority, 'medium');
  assert.equal(savedTicketRecord.status, 'open');
  assert.equal(savedTicketRecord.isUnassigned, true);
  assert.equal(emittedTicket.id, 'TKT-2050');
  assert.equal(notifiedPayload.data.clientCode, 'CL284');
});
