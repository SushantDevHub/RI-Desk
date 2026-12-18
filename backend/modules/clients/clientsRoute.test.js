import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import '../../config/env.js';
import { createClientsRouter } from '../../routes/clients.js';
import { getAllUsers } from '../../utils/userStore.js';
import { bulkUpsertClients } from '../../utils/clientStore.js';

test('Clients API enforces RBAC on KYC/import, supports 16 fields, and detects duplicate Client Codes', async () => {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_clients_route';
  }
  const users = await getAllUsers();
  const admin = users.find((u) => u.role === 'admin' && u.status !== 'inactive');
  const employee = users.find((u) => u.role === 'employee' && u.status !== 'inactive');
  assert.ok(admin && employee, 'Requires active admin and employee users');

  const adminToken = jwt.sign({ id: admin.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
  const employeeToken = jwt.sign({ id: employee.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

  const db = [
    {
      id: 'CLI-1001',
      clientCode: 'RC-001',
      companyName: 'Alpha Recharge',
      name: 'Karan Mehta',
      mobileNumber: '9876511111',
      whatsappNumber: '',
      email: '',
      website: '',
      state: 'Gujarat',
      cityState: 'Gujarat',
      monthlyRental: 2000,
      registrationDate: '2026-01-10',
      address: '',
      aadhaarNumber: '123456789012',
      panNumber: 'ABCDE1234F',
      gstNumber: '',
      services: ['Recharge'],
      features: ['API'],
      servicesFeatures: ['Recharge', 'API'],
      status: 'active',
      createdAt: '2026-01-10T00:00:00.000Z',
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
  ];

  const mockStore = {
    async getAllClients() {
      return [...db];
    },
    async findClientById(id) {
      const q = String(id || '').trim().toLowerCase();
      return (
        db.find((c) => c.id.toLowerCase() === q) ||
        db.find((c) => String(c.clientCode || '').trim().toLowerCase() === q) ||
        null
      );
    },
    async addClient(item) {
      db.push(item);
      return item;
    },
    async updateClient(id, updates) {
      const idx = db.findIndex((c) => c.id.toLowerCase() === String(id).toLowerCase());
      if (idx === -1) return null;
      db[idx] = { ...db[idx], ...updates };
      return db[idx];
    },
    async deleteClient(id) {
      const idx = db.findIndex((c) => c.id.toLowerCase() === String(id).toLowerCase());
      if (idx === -1) return null;
      const [removed] = db.splice(idx, 1);
      return removed;
    },
    async bulkUpsertClients(rows, opts) {
      return bulkUpsertClients(rows, {
        ...opts,
        existingClientsOverride: db,
        dbPool: null,
      });
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    '/api/clients',
    createClientsRouter({
      store: mockStore,
      statusApi: {
        async getStatusesByEntity() {
          return [{ value: 'active' }, { value: 'inactive' }];
        },
        async isValidEntityStatusValue() {
          return true;
        },
        slugifyStatusValue(v) {
          return String(v || 'active').trim().toLowerCase();
        },
      },
      notify: async () => {},
    })
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const port = server.address().port;

    // Employee sees masked/empty KYC and cannot access Admin detail or bulk import
    const empListRes = await fetch(`http://127.0.0.1:${port}/api/clients`, {
      headers: { Authorization: `Bearer ${employeeToken}` },
    });
    const empListBody = await empListRes.json();
    assert.equal(empListRes.status, 200);
    assert.equal(empListBody.clients[0].aadhaarNumber, '');
    assert.equal(empListBody.clients[0].panNumber, '');

    const empDetailRes = await fetch(`http://127.0.0.1:${port}/api/clients/CLI-1001`, {
      headers: { Authorization: `Bearer ${employeeToken}` },
    });
    assert.equal(empDetailRes.status, 403);

    const empBulkRes = await fetch(`http://127.0.0.1:${port}/api/clients/bulk`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${employeeToken}`,
      },
      body: JSON.stringify({ clients: [] }),
    });
    assert.equal(empBulkRes.status, 403);

    // Admin list returns masked KYC; Admin detail endpoint returns raw KYC
    const adminListRes = await fetch(`http://127.0.0.1:${port}/api/clients`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminListBody = await adminListRes.json();
    assert.equal(adminListBody.clients[0].aadhaarNumber, 'XXXX-XXXX-9012');
    assert.equal(adminListBody.clients[0].panNumber, 'XXXXXX234F');

    const adminDetailRes = await fetch(`http://127.0.0.1:${port}/api/clients/CLI-1001`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminDetailBody = await adminDetailRes.json();
    assert.equal(adminDetailRes.status, 200);
    assert.equal(adminDetailBody.client.aadhaarNumber, '123456789012');
    assert.equal(adminDetailBody.client.panNumber, 'ABCDE1234F');

    // Duplicate Client Code rejected on manual Create
    const dupCodeRes = await fetch(`http://127.0.0.1:${port}/api/clients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        clientCode: 'rc-001',
        companyName: 'Beta Co',
        name: 'Ravi Patel',
        mobileNumber: '9876522222',
        monthlyRental: 1500,
        registrationDate: '2026-03-01',
        services: ['Recharge'],
        features: ['API'],
      }),
    });
    assert.equal(dupCodeRes.status, 409);

    // Valid client with only the 7 required fields succeeds (optional fields blank)
    const createRes = await fetch(`http://127.0.0.1:${port}/api/clients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        clientCode: 'RC-002',
        companyName: 'Beta Co',
        name: 'Ravi Patel',
        mobileNumber: '9876522222',
        monthlyRental: 1500,
        registrationDate: '2026-03-01',
        services: ['Recharge'],
        features: ['API'],
        password: 'ignored_plaintext_password',
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(createBody.client.clientCode, 'RC-002');
    assert.equal(createBody.client.whatsappNumber, '');
    assert.equal('password' in createBody.client, false);

    // Bulk import returns imported, skipped, and failed counts cleanly
    const bulkRes = await fetch(`http://127.0.0.1:${port}/api/clients/bulk`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        duplicateMode: 'skip',
        clients: [
          {
            _rowNumber: 2,
            clientCode: 'RC-001',
            companyName: 'Duplicate Code',
            name: 'Dup Row',
            mobileNumber: '9876511111',
            monthlyRental: 2000,
            registrationDate: '2026-01-10',
            services: ['Recharge'],
            features: ['API'],
          },
          {
            _rowNumber: 3,
            clientCode: 'RC-BAD',
            companyName: 'Missing Date',
            name: 'Invalid Row',
            mobileNumber: '9876533333',
            monthlyRental: 1000,
            registrationDate: '',
            services: ['Recharge'],
            features: ['API'],
          },
        ],
      }),
    });
    const bulkBody = await bulkRes.json();
    assert.equal(bulkRes.status, 200);
    assert.equal(bulkBody.skippedCount, 1);
    assert.equal(bulkBody.failedCount, 1);
    assert.equal(bulkBody.errors[0].row, 3);

    // 1. Creating a client WITHOUT Client Code auto-generates unique sequential Client Code
    const autoCreateRes = await fetch(`http://127.0.0.1:${port}/api/clients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        companyName: 'Auto Code Co',
        name: 'Meena Shah',
        mobileNumber: '9876544444',
        monthlyRental: 2200,
        registrationDate: '2026-04-01',
        services: ['Recharge'],
        features: ['API'],
      }),
    });
    const autoCreateBody = await autoCreateRes.json();
    assert.equal(autoCreateRes.status, 201);
    assert.match(autoCreateBody.client.clientCode, /^CL\d+$/);

    // 2. Editing Client Code: empty code rejected (400), duplicate code rejected (409), unique succeeds (200)
    const emptyCodeEdit = await fetch(`http://127.0.0.1:${port}/api/clients/${encodeURIComponent(autoCreateBody.client.clientCode)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ clientCode: '' }),
    });
    assert.equal(emptyCodeEdit.status, 400);

    const dupCodeEdit = await fetch(`http://127.0.0.1:${port}/api/clients/${encodeURIComponent(autoCreateBody.client.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ clientCode: 'RC-001' }),
    });
    assert.equal(dupCodeEdit.status, 409);

    const validCodeEdit = await fetch(`http://127.0.0.1:${port}/api/clients/${encodeURIComponent(autoCreateBody.client.clientCode)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ clientCode: 'CL-900' }),
    });
    const validEditBody = await validCodeEdit.json();
    assert.equal(validCodeEdit.status, 200);
    assert.equal(validEditBody.client.clientCode, 'CL-900');

    // Editing a client with blank whatsappNumber on PUT is rejected (400), valid 10-digit succeeds (200)
    const emptyWaEdit = await fetch(`http://127.0.0.1:${port}/api/clients/${encodeURIComponent(autoCreateBody.client.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ whatsappNumber: '' }),
    });
    assert.equal(emptyWaEdit.status, 400);

    const validWaEdit = await fetch(`http://127.0.0.1:${port}/api/clients/${encodeURIComponent(autoCreateBody.client.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ whatsappNumber: '9876599999' }),
    });
    const validWaEditBody = await validWaEdit.json();
    assert.equal(validWaEdit.status, 200);
    assert.equal(validWaEditBody.client.whatsappNumber, '9876599999');

    // 3. Searching by Client Code & loading detail by Client Code
    const searchRes = await fetch(`http://127.0.0.1:${port}/api/clients?search=CL-900`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const searchBody = await searchRes.json();
    assert.equal(searchRes.status, 200);
    assert.equal(searchBody.clients.length, 1);
    assert.equal(searchBody.clients[0].clientCode, 'CL-900');

    const byCodeDetailRes = await fetch(`http://127.0.0.1:${port}/api/clients/RC-001`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const byCodeDetailBody = await byCodeDetailRes.json();
    assert.equal(byCodeDetailRes.status, 200);
    assert.equal(byCodeDetailBody.client.companyName, 'Alpha Recharge');

    // 4. Bulk import empty clientCode rejects when autoGenerateMissingCodes=false and succeeds when true
    const emptyBulkRes = await fetch(`http://127.0.0.1:${port}/api/clients/bulk`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        duplicateMode: 'skip',
        autoGenerateMissingCodes: false,
        clients: [
          {
            _rowNumber: 2,
            clientCode: '',
            companyName: 'No Code Co',
            name: 'Zara',
            mobileNumber: '9876555555',
            monthlyRental: 1200,
            registrationDate: '2026-04-02',
            services: ['Recharge'],
            features: ['API'],
          },
        ],
      }),
    });
    const emptyBulkBody = await emptyBulkRes.json();
    assert.equal(emptyBulkBody.failedCount, 1);

    const autoBulkRes = await fetch(`http://127.0.0.1:${port}/api/clients/bulk`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        duplicateMode: 'skip',
        autoGenerateMissingCodes: true,
        clients: [
          {
            _rowNumber: 2,
            clientCode: '',
            companyName: 'Auto Gen Bulk Co',
            name: 'Zara',
            mobileNumber: '9876555555',
            monthlyRental: 1200,
            registrationDate: '2026-04-02',
            services: ['Recharge'],
            features: ['API'],
          },
        ],
      }),
    });
    const autoBulkBody = await autoBulkRes.json();
    assert.equal(autoBulkBody.importedCount, 1);
    assert.match(autoBulkBody.importedClients[0].clientCode, /^CL\d+$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
