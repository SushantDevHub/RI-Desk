import assert from 'node:assert/strict';
import test from 'node:test';

import {
  analyzeSpreadsheetData,
  transformMappedRows,
  SECURITY_IGNORED_FIELD,
  normalizeImportDate,
  readClientSpreadsheetFile,
} from './clientImportParser.js';
import { matchesClientSearch } from '../../utils/formValidation.js';

const COMPANY_EXCEL_HEADERS = [
  'Client Code',
  'First Name',
  'Last Name',
  'Display Name',
  'Email',
  'Mobile No',
  'PAN',
  'ADHAAR NO',
  'Company Name (GST)',
  'PAN (GST)',
  'GSTIN',
  'Web Site',
  'Country',
  'Address (GST)',
  'City',
  'State',
  'Pincode',
  'Server Name',
  'Server IP',
  'Services',
  'MMC',
  'NEW MMC',
  'Difference',
  'Join Date',
  'Final Price',
  'Referrer',
  'Features',
  'Username',
  'Password',
  'DB Password',
];

const SAMPLE_COMPANY_ROW = {
  _rowNumber: 2,
  'Client Code': 'RC-101',
  'First Name': 'Rajesh',
  'Last Name': 'Sharma',
  'Display Name': 'Rajesh S',
  Email: 'rajesh@sharmahub.in',
  'Mobile No': '+91 98765 43210',
  PAN: 'ABCDE1234F',
  'ADHAAR NO': '1234 5678 9012',
  'Company Name (GST)': 'Sharma Recharge Pvt Ltd',
  'PAN (GST)': 'ZZZDE1234Z',
  GSTIN: '24ABCDE1234F1Z5',
  'Web Site': 'https://sharmahub.in',
  Country: 'India',
  'Address (GST)': '102 Sunrise Complex, CG Road',
  City: 'Ahmedabad',
  State: 'Gujarat',
  Pincode: '380009',
  'Server Name': 'SRV-01',
  'Server IP': '10.0.0.15',
  Services: 'Recharge, DTH, Electricity',
  MMC: 1500,
  'NEW MMC': 2000,
  Difference: 500,
  'Join Date': '15/01/2026',
  'Final Price': '₹ 1,800',
  Referrer: 'Partner A',
  Features: 'WhatsApp, API',
  Username: 'secret_user',
  Password: 'plaintext_password_123',
  'DB Password': 'db_secret_password',
};

test('analyzeSpreadsheetData maps company Excel headers accurately, keeps Monthly Rental unselected, and blocks credential columns', () => {
  const analysis = analyzeSpreadsheetData(COMPANY_EXCEL_HEADERS, [SAMPLE_COMPANY_ROW]);

  assert.equal(analysis.initialMapping['Client Code'], 'clientCode');
  assert.equal(analysis.initialMapping['First Name'], 'name');
  assert.equal(analysis.initialMapping['Last Name'], 'name');
  assert.equal(analysis.initialMapping['Display Name'], '');
  assert.equal(analysis.initialMapping.Email, 'email');
  assert.equal(analysis.initialMapping['Mobile No'], 'mobileNumber');
  assert.equal(analysis.initialMapping.PAN, 'panNumber');
  assert.equal(analysis.initialMapping['PAN (GST)'], '');
  assert.equal(analysis.initialMapping['ADHAAR NO'], 'aadhaarNumber');
  assert.equal(analysis.initialMapping['Company Name (GST)'], 'companyName');
  assert.equal(analysis.initialMapping.GSTIN, 'gstNumber');
  assert.equal(analysis.initialMapping['Web Site'], 'website');
  assert.equal(analysis.initialMapping['Address (GST)'], 'address');
  assert.equal(analysis.initialMapping.State, 'state');
  assert.equal(analysis.initialMapping['Join Date'], 'registrationDate');
  assert.equal(analysis.initialMapping.Services, 'services');
  assert.equal(analysis.initialMapping.Features, 'features');

  // Ignored unmatched fields remain unmapped
  for (const ignoredCol of ['Country', 'City', 'Pincode', 'Server Name', 'Server IP', 'Referrer']) {
    assert.equal(analysis.initialMapping[ignoredCol], '', `${ignoredCol} must not be forced`);
  }

  // Monthly Rental candidates must NOT be arbitrarily auto-selected
  assert.equal(analysis.requiresRentalSelection, true);
  assert.deepEqual(analysis.rentalCandidates, ['MMC', 'NEW MMC', 'Difference', 'Final Price']);
  for (const rentalCol of ['MMC', 'NEW MMC', 'Difference', 'Final Price']) {
    assert.equal(analysis.initialMapping[rentalCol], '');
  }

  // Security columns blocked & credential values scrubbed immediately
  for (const secCol of ['Username', 'Password', 'DB Password']) {
    const info = analysis.columnInfos.find((c) => c.headerKey === secCol);
    assert.equal(info.isSecurityBlocked, true);
    assert.equal(analysis.initialMapping[secCol], SECURITY_IGNORED_FIELD);
    assert.equal(info.sampleValue, '[Excluded — Security Policy]');
    assert.equal(secCol in analysis.rawRows[0], false);
  }

  // Aadhaar & PAN sample values masked
  const aadhaarInfo = analysis.columnInfos.find((c) => c.headerKey === 'ADHAAR NO');
  const panInfo = analysis.columnInfos.find((c) => c.headerKey === 'PAN');
  assert.equal(aadhaarInfo.sampleValue, 'XXXX-XXXX-9012');
  assert.equal(panInfo.sampleValue, 'XXXXXX234F');
});

test('transformMappedRows combines First + Last Name, applies chosen Monthly Rental, handles conditional WhatsApp fallback, and validates rows', () => {
  const analysis = analyzeSpreadsheetData(COMPANY_EXCEL_HEADERS, [
    SAMPLE_COMPANY_ROW,
    {
      ...SAMPLE_COMPANY_ROW,
      _rowNumber: 3,
      'Client Code': 'RC-102',
      'Mobile No': 'invalid',
      'ADHAAR NO': '1234',
      'Final Price': 'bad-price',
    },
  ]);

  // Fails rental mapping before admin chooses one of the candidates
  const unmappedRentalRows = transformMappedRows(analysis.rawRows, analysis.initialMapping, {
    columnInfos: analysis.columnInfos,
    autoFillWhatsappFromMobile: true,
  });
  assert.ok(unmappedRentalRows[0]._rowErrors.includes('Monthly Rental column not mapped'));

  // Admin picks Final Price for Monthly Rental
  const selectedMapping = { ...analysis.initialMapping, 'Final Price': 'monthlyRental' };
  const transformed = transformMappedRows(analysis.rawRows, selectedMapping, {
    columnInfos: analysis.columnInfos,
    autoFillWhatsappFromMobile: true,
  });

  assert.equal(transformed[0]._validationError, '');
  assert.equal(transformed[0].clientCode, 'RC-101');
  assert.equal(transformed[0].name, 'Rajesh Sharma');
  assert.equal(transformed[0].companyName, 'Sharma Recharge Pvt Ltd');
  assert.equal(transformed[0].mobileNumber, '919876543210');
  assert.equal(transformed[0].whatsappNumber, '9876543210');
  assert.equal(transformed[0].monthlyRental, 1800);
  assert.equal(transformed[0].registrationDate, '2026-01-15');
  assert.equal(transformed[0].state, 'Gujarat');
  assert.equal(transformed[0].aadhaarNumber, '123456789012');
  assert.equal(transformed[0].panNumber, 'ABCDE1234F');
  assert.equal(transformed[0].gstNumber, '24ABCDE1234F1Z5');

  // Leaving WhatsApp blank for review when toggled off or separate WhatsApp column exists
  const reviewBlankWa = transformMappedRows(analysis.rawRows, selectedMapping, {
    columnInfos: analysis.columnInfos,
    autoFillWhatsappFromMobile: false,
  });
  assert.equal(reviewBlankWa[0].whatsappNumber, '');

  const withSeparateWaAnalysis = analyzeSpreadsheetData(
    ['Company Name', 'Client Name', 'Mobile No', 'WhatsApp Number', 'Monthly Rental', 'Join Date', 'Services', 'Features'],
    [
      {
        _rowNumber: 2,
        'Company Name': 'Co A',
        'Client Name': 'Amit Patel',
        'Mobile No': '9876543210',
        'WhatsApp Number': '',
        'Monthly Rental': 1200,
        'Join Date': '2026-02-10',
        Services: 'Recharge',
        Features: 'SMS',
      },
    ]
  );
  const separateWaRows = transformMappedRows(
    withSeparateWaAnalysis.rawRows,
    withSeparateWaAnalysis.initialMapping,
    {
      columnInfos: withSeparateWaAnalysis.columnInfos,
      autoFillWhatsappFromMobile: true,
      autoGenerateMissingCodes: true,
    }
  );
  assert.equal(separateWaRows[0].whatsappNumber, '');
  assert.equal(separateWaRows[0]._validationError, '');
  assert.equal(separateWaRows[0].clientCode, 'CL001');

  // Row 3 invalid fields surfaced cleanly
  assert.ok(transformed[1]._rowErrors.includes('Invalid/Missing Mobile Number'));
  assert.ok(transformed[1]._rowErrors.includes('Invalid Monthly Rental (₹)'));
  assert.ok(transformed[1]._rowErrors.includes('Invalid Aadhaar Card (must be 12 digits)'));

  // Excel serial date parsing
  assert.deepEqual(normalizeImportDate(46037), { valid: true, value: '2026-01-15' });
});

test('handles real Excel datetime strings, fractional serials, IST Dates, placeholders, multi-mobiles, and fallbacks', async () => {
  // Datetime and varied calendar string formats
  assert.deepEqual(normalizeImportDate('15/01/2026 10:30:00'), { valid: true, value: '2026-01-15' });
  assert.deepEqual(normalizeImportDate('15-01-2026 04:15 PM'), { valid: true, value: '2026-01-15' });
  assert.deepEqual(normalizeImportDate('15-Jan-26'), { valid: true, value: '2026-01-15' });
  assert.deepEqual(normalizeImportDate('2026/01/15 11:00'), { valid: true, value: '2026-01-15' });
  assert.deepEqual(normalizeImportDate('15th Jan 2026'), { valid: true, value: '2026-01-15' });
  assert.deepEqual(normalizeImportDate('20260115'), { valid: true, value: '2026-01-15' });

  // Fractional afternoon Excel serial uses Math.floor instead of rolling over +1 day
  assert.deepEqual(normalizeImportDate(46037.75), { valid: true, value: '2026-01-15' });

  // SheetJS IST midnight Date object (UTC 18:29:59.957 of prior day) stays on 2026-01-15
  assert.deepEqual(normalizeImportDate(new Date('2026-01-14T18:29:59.957Z')), {
    valid: true,
    value: '2026-01-15',
  });

  // Zero-date & placeholder strings treat cell as blank/missing rather than unparseable garbage
  assert.deepEqual(normalizeImportDate('0000-00-00'), { valid: true, value: '' });
  assert.deepEqual(normalizeImportDate('NA'), { valid: true, value: '' });
  assert.deepEqual(normalizeImportDate(0), { valid: true, value: '' });

  // Multi-mobile string + placeholders + blank required cells (fallback off vs fallback on)
  const messyAnalysis = analyzeSpreadsheetData(
    [
      'Client Code',
      'First Name',
      'Last Name',
      'Display Name',
      'Email',
      'Mobile No',
      'PAN',
      'ADHAAR NO',
      'Company Name (GST)',
      'GSTIN',
      'Web Site',
      'State',
      'MMC',
      'Join Date',
      'Services',
      'Features',
    ],
    [
      {
        _rowNumber: 8,
        'Client Code': 'RC / 08',
        'First Name': 'Suresh',
        'Last Name': 'Mehta',
        'Display Name': 'Mehta Telecom',
        Email: 'NA',
        'Mobile No': '9876543210 / 9825012345',
        PAN: 'NA',
        'ADHAAR NO': '0',
        'Company Name (GST)': '',
        GSTIN: 'Unregistered',
        'Web Site': 'Nil',
        State: 'Gujarat',
        MMC: '1500',
        'Join Date': '',
        Services: '',
        Features: '',
      },
    ]
  );
  const mappingWithRental = { ...messyAnalysis.initialMapping, MMC: 'monthlyRental' };

  // Strict mode: blank Company Name (GST), blank Join Date, blank Services/Features stay flagged
  const strictRows = transformMappedRows(messyAnalysis.rawRows, mappingWithRental, {
    columnInfos: messyAnalysis.columnInfos,
    autoFillWhatsappFromMobile: true,
  });
  assert.equal(strictRows[0].mobileNumber, '9876543210');
  assert.equal(strictRows[0].whatsappNumber, '9876543210');
  assert.equal(strictRows[0].email, '');
  assert.equal(strictRows[0].panNumber, '');
  assert.equal(strictRows[0].aadhaarNumber, '');
  assert.equal(strictRows[0].gstNumber, '');
  assert.equal(strictRows[0].website, '');
  assert.equal(strictRows[0]._missingCompanyName, true);
  assert.equal(strictRows[0]._missingRegDate, true);
  assert.equal(strictRows[0]._missingServices, true);
  assert.equal(strictRows[0]._missingFeatures, true);
  assert.ok(strictRows[0]._rowErrors.includes('Missing Company Name'));
  assert.ok(strictRows[0]._rowErrors.includes('Missing Registration Date'));
  assert.ok(strictRows[0]._rowErrors.includes('Missing Services'));
  assert.ok(strictRows[0]._rowErrors.includes('Missing Features'));

  // With Admin-supplied fallback options: Display Name + fallback Reg Date + default Services/Features resolve cleanly
  const resolvedRows = transformMappedRows(messyAnalysis.rawRows, mappingWithRental, {
    columnInfos: messyAnalysis.columnInfos,
    autoFillWhatsappFromMobile: true,
    defaultRegistrationDate: '2026-04-01',
    fallbackCompanyFromName: true,
    defaultServices: ['Recharge'],
    defaultFeatures: ['API'],
  });
  assert.equal(resolvedRows[0]._validationError, '');
  assert.equal(resolvedRows[0].companyName, 'Mehta Telecom');
  assert.equal(resolvedRows[0].registrationDate, '2026-04-01');
  assert.deepEqual(resolvedRows[0].services, ['Recharge']);
  assert.deepEqual(resolvedRows[0].features, ['API']);

  // Real XLSX buffer read via SheetJS (cellDates: false preserves exact Excel serial date without timezone drift)
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([
    ['Company Name (GST)', 'First Name', 'Last Name', 'Mobile No', 'Final Price', 'Join Date', 'Services', 'Features'],
    ['Apex Telecom', 'Neha', 'Joshi', '9825098250', 2200, { t: 'n', v: 46037, z: 'dd-mmm-yy' }, 'Recharge', 'Web Panel'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Clients');
  const xlsxBytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });

  const fileAnalysis = await readClientSpreadsheetFile({
    name: 'company-clients.xlsx',
    arrayBuffer: async () => xlsxBytes,
  });
  const fileRows = transformMappedRows(
    fileAnalysis.rawRows,
    { ...fileAnalysis.initialMapping, 'Final Price': 'monthlyRental' },
    {
      columnInfos: fileAnalysis.columnInfos,
      autoFillWhatsappFromMobile: true,
      autoGenerateMissingCodes: true,
      existingClients: [{ clientCode: 'CL291' }],
    }
  );
  assert.equal(fileRows.length, 1);
  assert.equal(fileRows[0]._validationError, '');
  assert.equal(fileRows[0].clientCode, 'CL292');
  assert.equal(fileRows[0]._autoGeneratedCode, true);
  assert.equal(fileRows[0].registrationDate, '2026-01-15');

  // Strict missing Client Code rejected when autoGenerateMissingCodes is false
  const strictBlankCode = transformMappedRows(
    fileAnalysis.rawRows,
    { ...fileAnalysis.initialMapping, 'Final Price': 'monthlyRental' },
    { columnInfos: fileAnalysis.columnInfos, autoFillWhatsappFromMobile: true }
  );
  assert.ok(strictBlankCode[0]._rowErrors.includes('Missing Client Code'));

  // Searching visible clientCode CL278 matches, while internal DB id CLI-1262 is ignored in search
  const visibleClient = {
    id: 'CLI-1262',
    clientCode: 'CL278',
    companyName: 'Sunrise Hub',
    name: 'Kiran Patel',
    mobileNumber: '9876543210',
  };
  assert.equal(matchesClientSearch(visibleClient, 'CL278'), true);
  assert.equal(matchesClientSearch(visibleClient, 'CLI-1262'), false);
});

test('reads CSV client imports with SheetJS', async () => {
  const csv = [
    'Client Code,Company Name (GST),First Name,Last Name,Mobile No,Final Price,Join Date,Services,Features',
    'CL292,Apex Telecom,Neha,Joshi,9825098250,2200,2026-01-15,Recharge,Web Panel',
  ].join('\n');
  const csvBytes = new TextEncoder().encode(csv);
  const analysis = await readClientSpreadsheetFile({
    name: 'company-clients.csv',
    arrayBuffer: async () => csvBytes.buffer,
  });

  assert.equal(analysis.rawRows.length, 1);
  assert.equal(analysis.rawRows[0]['Company Name (GST)'], 'Apex Telecom');

  const rows = transformMappedRows(
    analysis.rawRows,
    { ...analysis.initialMapping, 'Final Price': 'monthlyRental' },
    {
      columnInfos: analysis.columnInfos,
      autoFillWhatsappFromMobile: true,
    }
  );
  assert.equal(rows[0]._validationError, '');
  assert.equal(rows[0].clientCode, 'CL292');
});
