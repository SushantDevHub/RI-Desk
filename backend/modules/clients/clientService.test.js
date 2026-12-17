import assert from 'node:assert/strict';
import test from 'node:test';

import {
  maskAadhaar,
  maskPan,
  redactClientForViewer,
  stripForbiddenCredentialKeys,
  validateCreateOrImportClientRow,
} from './clientService.js';
import {
  generateNextClientCode,
  resolveClientCodeCleanupPlan,
} from './clientCodeService.js';
import { bulkUpsertClients } from '../../utils/clientStore.js';

test('Sensitive KYC masking and credential stripping protect Aadhaar, PAN, and passwords', () => {
  assert.equal(maskAadhaar('123456789012'), 'XXXX-XXXX-9012');
  assert.equal(maskPan('ABCDE1234F'), 'XXXXXX234F');

  const stripped = stripForbiddenCredentialKeys({
    name: 'Rajesh',
    username: 'admin1',
    password: 'pw',
    DB_Password: 'dbpw',
    dbPassword: 'secret',
  });
  assert.deepEqual(stripped, { name: 'Rajesh' });

  const sample = {
    id: 'CLI-1001',
    name: 'Rajesh',
    aadhaarNumber: '123456789012',
    panNumber: 'ABCDE1234F',
    password: 'leak',
  };
  const employeeView = redactClientForViewer(sample, { isAdmin: false });
  assert.equal(employeeView.aadhaarNumber, '');
  assert.equal(employeeView.panNumber, '');
  assert.equal(employeeView.hasAadhaar, false);
  assert.equal('password' in employeeView, false);

  const adminListView = redactClientForViewer(sample, { isAdmin: true, includeRawKyc: false });
  assert.equal(adminListView.aadhaarNumber, 'XXXX-XXXX-9012');
  assert.equal(adminListView.panNumber, 'XXXXXX234F');
  assert.equal(adminListView.hasAadhaar, true);
});

test('validateCreateOrImportClientRow enforces the 7 required and 9 optional client fields accurately', () => {
  const minimalValid = validateCreateOrImportClientRow({
    companyName: 'Minimal Co',
    name: 'Neha Verma',
    mobileNumber: '9876543210',
    monthlyRental: 2500,
    registrationDate: '2026-12-01',
    services: ['Recharge'],
    features: ['API'],
  });
  assert.equal(minimalValid.valid, true, minimalValid.error);
  assert.equal(minimalValid.normalized.whatsappNumber, '');
  assert.equal(minimalValid.normalized.email, '');

  const missingRequired = validateCreateOrImportClientRow({
    companyName: 'Co',
    name: 'Neha',
    mobileNumber: '9876543210',
  });
  assert.equal(missingRequired.valid, false);
  assert.ok(missingRequired.errors.some((e) => e.includes('Monthly Rental')));
  assert.ok(missingRequired.errors.some((e) => e.includes('Registration Date')));
  assert.ok(missingRequired.errors.some((e) => e.includes('Service')));
  assert.ok(missingRequired.errors.some((e) => e.includes('Feature')));
});

test('bulkUpsertClients uses transactions, handles duplicate Client Codes skip/update, and rolls back on SQL failure', async () => {
  const existing = [
    {
      id: 'CLI-1001',
      clientCode: 'RC-100',
      companyName: 'Existing Co',
      name: 'Old Name',
      mobileNumber: '9876500001',
      monthlyRental: 1000,
      registrationDate: '2026-01-01',
      aadhaarNumber: '111122223333',
      panNumber: 'ABCDE1234F',
      services: ['Recharge'],
      features: ['API'],
      status: 'active',
    },
  ];

  const txLog = [];
  const makeMockPool = ({ failOnSecond = false } = {}) => {
    let execCount = 0;
    return {
      async getConnection() {
        return {
          async beginTransaction() {
            txLog.push('BEGIN');
          },
          async execute(sql) {
            execCount += 1;
            txLog.push(`EXEC:${execCount}`);
            if (failOnSecond && execCount >= 2) {
              throw new Error('Simulated DB error');
            }
            assert.ok(sql.includes('INSERT INTO clients'));
            return [{ affectedRows: 1 }];
          },
          async commit() {
            txLog.push('COMMIT');
          },
          async rollback() {
            txLog.push('ROLLBACK');
          },
          release() {
            txLog.push('RELEASE');
          },
        };
      },
    };
  };

  // Partial import with Skip duplicates + 1 invalid row
  const skipResult = await bulkUpsertClients(
    [
      {
        _rowNumber: 2,
        clientCode: 'rc-100',
        companyName: 'Existing Co Updated',
        name: 'New Name',
        mobileNumber: '9876500001',
        monthlyRental: 1500,
        registrationDate: '2026-02-01',
        services: ['Recharge'],
        features: ['API'],
      },
      {
        _rowNumber: 3,
        clientCode: 'RC-200',
        companyName: 'Brand New Co',
        name: 'Suresh Nair',
        mobileNumber: '9876500002',
        monthlyRental: 2000,
        registrationDate: '15/02/2026',
        aadhaarNumber: '123456789012',
        panNumber: 'ABCDE1234F',
        services: ['DTH'],
        features: ['WhatsApp'],
        password: 'should_not_persist',
      },
      {
        _rowNumber: 4,
        clientCode: 'RC-BAD',
        companyName: '',
        name: 'Broken Row',
        mobileNumber: '123',
      },
    ],
    {
      duplicateMode: 'skip',
      existingClientsOverride: existing,
      dbPool: makeMockPool(),
    }
  );

  assert.equal(skipResult.importedCount, 1);
  assert.equal(skipResult.updatedCount, 0);
  assert.equal(skipResult.skippedCount, 1);
  assert.equal(skipResult.failedCount, 1);
  assert.equal(skipResult.importedClients[0].aadhaarNumber, 'XXXX-XXXX-9012');
  assert.equal('password' in skipResult.importedClients[0], false);
  assert.deepEqual(txLog, ['BEGIN', 'EXEC:1', 'COMMIT', 'RELEASE']);

  // Update Existing mode
  txLog.length = 0;
  const updateResult = await bulkUpsertClients(
    [
      {
        _rowNumber: 2,
        clientCode: 'RC-100',
        companyName: 'Existing Co Renamed',
        name: 'Updated Name',
        mobileNumber: '9876500001',
        monthlyRental: 3200,
        registrationDate: '2026-01-01',
        services: ['Recharge'],
        features: ['API'],
      },
    ],
    {
      duplicateMode: 'update',
      existingClientsOverride: existing,
      dbPool: makeMockPool(),
    }
  );
  assert.equal(updateResult.updatedCount, 1);
  assert.equal(updateResult.updatedClients[0].id, 'CLI-1001');
  assert.equal(updateResult.updatedClients[0].monthlyRental, 3200);

  // Transaction rollback test
  txLog.length = 0;
  await assert.rejects(
    () =>
      bulkUpsertClients(
        [
          {
            _rowNumber: 2,
            clientCode: 'RC-100',
            companyName: 'Upd Co',
            name: 'Upd Name',
            mobileNumber: '9876500001',
            monthlyRental: 1200,
            registrationDate: '2026-01-01',
            services: ['Recharge'],
            features: ['API'],
          },
          {
            _rowNumber: 3,
            clientCode: 'RC-300',
            companyName: 'New Co',
            name: 'New Name',
            mobileNumber: '9876500009',
            monthlyRental: 1500,
            registrationDate: '2026-01-01',
            services: ['Recharge'],
            features: ['API'],
          },
        ],
        {
          duplicateMode: 'update',
          existingClientsOverride: existing,
          dbPool: makeMockPool({ failOnSecond: true }),
        }
      ),
    /Simulated DB error/
  );
  assert.ok(txLog.includes('ROLLBACK'));
  assert.equal(txLog.includes('COMMIT'), false);
});

test('validateCreateOrImportClientRow handles real Excel datetime formats, IST Dates, placeholders, client codes, and multi-mobiles', () => {
  const baseValid = {
    companyName: 'Sunrise Enterprises',
    name: 'Vikram Patel',
    mobileNumber: '9876543210 / 9825012345',
    monthlyRental: 2500,
    services: ['Recharge'],
    features: ['API'],
  };

  // Datetime strings, named months, fractional serials, IST Date rounding, and relaxed client code punctuation
  const res1 = validateCreateOrImportClientRow(
    {
      ...baseValid,
      clientCode: 'RC / 2026 (A)',
      registrationDate: '15/01/2026 10:30:00',
      email: 'NA',
      website: 'Nil',
      aadhaarNumber: '0',
      panNumber: 'NA',
      gstNumber: 'Unregistered',
    },
    { flexibleDate: true }
  );
  assert.equal(res1.errors.length, 0);
  assert.equal(res1.normalized.registrationDate, '2026-01-15');
  assert.equal(res1.normalized.mobileNumber, '9876543210');
  assert.equal(res1.normalized.email, '');
  assert.equal(res1.normalized.website, '');
  assert.equal(res1.normalized.aadhaarNumber, '');
  assert.equal(res1.normalized.panNumber, '');
  assert.equal(res1.normalized.gstNumber, '');

  const dateSamples = [
    ['15-01-2026 04:15 PM', '2026-01-15'],
    ['15-Jan-26', '2026-01-15'],
    ['2026/01/15 11:00', '2026-01-15'],
    ['15th Jan 2026', '2026-01-15'],
    ['20260115', '2026-01-15'],
    [46037.75, '2026-01-15'],
    [new Date('2026-01-14T18:29:59.957Z'), '2026-01-15'],
  ];

  for (const [inputDate, expectedYmd] of dateSamples) {
    const check = validateCreateOrImportClientRow(
      {
        ...baseValid,
        registrationDate: inputDate,
      },
      { flexibleDate: true }
    );
    assert.equal(check.errors.length, 0, `Expected ${String(inputDate)} to pass validation`);
    assert.equal(check.normalized.registrationDate, expectedYmd);
  }

  // Zero-date & truly invalid dates still rejected properly for Registration Date (required)
  const zeroDateCheck = validateCreateOrImportClientRow(
    {
      ...baseValid,
      registrationDate: '0000-00-00',
    },
    { flexibleDate: true }
  );
  assert.ok(zeroDateCheck.errors.includes('Valid Registration Date is required.'));
});

test('resolveClientCodeCleanupPlan fixes missing and duplicate Client Codes losslessly without deleting records', () => {
  const rows = [
    { id: 'CLI-1001', clientCode: 'CL001', companyName: 'A', name: 'A', createdAt: '2026-01-01T00:00:00.000Z' },
    { id: 'CLI-1002', clientCode: '', companyName: 'B', name: 'B', createdAt: '2026-01-02T00:00:00.000Z' },
    { id: 'CLI-1003', clientCode: '   ', companyName: 'C', name: 'C', createdAt: '2026-01-03T00:00:00.000Z' },
    { id: 'CLI-1004', clientCode: 'cl001', companyName: 'DupA', name: 'DupA', createdAt: '2026-01-04T00:00:00.000Z' },
    { id: 'CLI-1005', clientCode: 'CL-284', companyName: 'D', name: 'D', createdAt: '2026-01-05T00:00:00.000Z' },
  ];

  const plan = resolveClientCodeCleanupPlan(rows);
  assert.equal(plan.totalClients, 5);
  assert.equal(plan.missingCount, 2);
  assert.equal(plan.duplicateCount, 1);
  assert.equal(plan.duplicatesResolved[0].id, 'CLI-1004');
  assert.equal(plan.duplicatesResolved[0].newCode, 'CL285');
  assert.equal(plan.missingFixed[0].id, 'CLI-1002');
  assert.equal(plan.missingFixed[0].newCode, 'CL286');
  assert.equal(plan.missingFixed[1].id, 'CLI-1003');
  assert.equal(plan.missingFixed[1].newCode, 'CL287');

  assert.equal(generateNextClientCode([...rows, { clientCode: 'CL287' }]), 'CL288');
});

test('bulkUpsertClients requires explicit opt-in to auto-generate missing codes and protects existing codes', async () => {
  const existing = [
    {
      id: 'CLI-1001',
      clientCode: 'CL010',
      companyName: 'Alpha Co',
      name: 'Kiran',
      mobileNumber: '9876500001',
      monthlyRental: 1000,
      registrationDate: '2026-01-01',
      services: ['Recharge'],
      features: ['API'],
      status: 'active',
    },
  ];

  // Missing clientCode rejected when autoGenerateMissingCodes is false
  const strictRes = await bulkUpsertClients(
    [
      {
        _rowNumber: 2,
        clientCode: '',
        companyName: 'Blank Code Co',
        name: 'Amit',
        mobileNumber: '9876500099',
        monthlyRental: 1500,
        registrationDate: '2026-01-05',
        services: ['Recharge'],
        features: ['API'],
      },
    ],
    { duplicateMode: 'skip', autoGenerateMissingCodes: false, existingClientsOverride: existing, dbPool: null }
  );
  assert.equal(strictRes.failedCount, 1);
  assert.match(strictRes.errors[0].reason, /Client Code is required/i);

  // Explicit opt-in generates sequential unique Client Codes without overwriting existing Client Codes
  const optInRes = await bulkUpsertClients(
    [
      {
        _rowNumber: 2,
        clientCode: '',
        companyName: 'Auto Co 1',
        name: 'Amit',
        mobileNumber: '9876500099',
        monthlyRental: 1500,
        registrationDate: '2026-01-05',
        services: ['Recharge'],
        features: ['API'],
      },
      {
        _rowNumber: 3,
        clientCode: 'NEW-999',
        companyName: 'Mismatch Overwrite',
        name: 'Kiran',
        mobileNumber: '9876500001',
        monthlyRental: 1500,
        registrationDate: '2026-01-05',
        services: ['Recharge'],
        features: ['API'],
      },
    ],
    { duplicateMode: 'update', autoGenerateMissingCodes: true, existingClientsOverride: existing, dbPool: null }
  );
  assert.equal(optInRes.importedCount, 1);
  assert.equal(optInRes.importedClients[0].clientCode, 'CL011');
  assert.equal(optInRes.failedCount, 1);
  assert.match(optInRes.errors[0].reason, /cannot overwrite/i);
});
