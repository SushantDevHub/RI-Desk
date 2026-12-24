import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncClientsWithTickets } from '../utils/clientStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENTS_FILE = path.join(__dirname, '..', 'data', 'clients.json');
let originalClientsRaw = null;

before(() => {
  originalClientsRaw = fs.existsSync(CLIENTS_FILE)
    ? fs.readFileSync(CLIENTS_FILE, 'utf-8')
    : null;
});

after(() => {
  if (originalClientsRaw === null) {
    if (fs.existsSync(CLIENTS_FILE)) fs.unlinkSync(CLIENTS_FILE);
  } else {
    fs.writeFileSync(CLIENTS_FILE, originalClientsRaw, 'utf-8');
  }
});

test('syncClientsWithTickets removes stale deleted tickets and matches by clientId/clientCode', () => {
  const baseClients = [
    {
      id: 'CLI-1270',
      clientCode: 'CL293',
      name: 'Rohan Traders',
      companyName: 'Rohan Traders',
      mobileNumber: '9876501234',
      ticketCount: 2,
      tickets: [
        { id: 'TKT-1020', subject: 'Ghost 1', status: 'open' },
        { id: 'TKT-1021', subject: 'Ghost 2', status: 'open' },
      ],
      createdBy: 'Ticket Sync',
    },
    {
      id: 'CLI-1008',
      clientCode: 'CL285',
      name: 'rakesh Kumar',
      companyName: 'allpay.in',
      mobileNumber: '6207232311',
      ticketCount: 1,
      tickets: [{ id: 'TKT-1001', subject: 'Deleted ticket', status: 'open' }],
      createdBy: 'Ticket Sync',
    },
  ];

  const liveTickets = [
    {
      id: 'TKT-1019',
      subject: 'Live Recharge Issue',
      category: 'Recharge',
      priority: 'medium',
      status: 'open',
      clientId: 'CLI-1008',
      clientCode: 'CL285',
      client: 'rakesh Kumar',
      companyName: 'allpay.in',
      clientMobile: '6207232311',
      createdAt: '2026-12-17T10:05:40.462Z',
    },
    {
      id: 'TKT-1022',
      subject: 'Mobile-only match for same client',
      category: 'Electricity',
      priority: 'low',
      status: 'open',
      client: 'rakesh Kumar',
      clientMobile: '6207232311',
      createdAt: '2026-12-18T10:05:40.462Z',
    },
  ];

  const synced = syncClientsWithTickets(baseClients, liveTickets, {});
  const rohan = synced.find((c) => c.id === 'CLI-1270');
  const rakesh = synced.find((c) => c.id === 'CLI-1008');

  assert.equal(rohan.ticketCount, 0);
  assert.deepEqual(rohan.tickets, []);

  assert.equal(rakesh.ticketCount, 2);
  assert.deepEqual(
    rakesh.tickets.map((t) => t.id),
    ['TKT-1022', 'TKT-1019']
  );
});
