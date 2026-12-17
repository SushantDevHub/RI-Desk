// `xlsx` is dynamically imported inside read/download/export functions
// so the Excel bundle is only downloaded when importing or exporting spreadsheets.

import {
  EMAIL_REGEX,
  AADHAAR_REGEX,
  PAN_REGEX,
  GST_REGEX,
  MOBILE_10_REGEX,
  CLIENT_CODE_REGEX,
  isValidWebsiteUrl,
  formatSequentialClientCode,
  extractMaxClientCodeNumber,
} from '../../utils/formValidation.js';

export const SECURITY_IGNORED_FIELD = '__security_ignored__';

export const RI_DESK_CLIENT_FIELDS = [
  { key: 'clientCode', label: 'Client Code', required: false, multiColumn: false },
  { key: 'companyName', label: 'Company Name', required: true, multiColumn: false },
  { key: 'name', label: 'Client Name', required: true, multiColumn: true, joiner: ' ' },
  { key: 'mobileNumber', label: 'Mobile Number', required: true, multiColumn: false },
  { key: 'whatsappNumber', label: 'WhatsApp Number', required: false, multiColumn: false },
  { key: 'email', label: 'Email Address', required: false, multiColumn: false },
  { key: 'website', label: 'Website URL', required: false, multiColumn: false },
  { key: 'state', label: 'State', required: false, multiColumn: false },
  { key: 'monthlyRental', label: 'Monthly Rental (₹)', required: true, multiColumn: false },
  { key: 'registrationDate', label: 'Registration Date', required: true, multiColumn: false },
  { key: 'address', label: 'Office Address', required: false, multiColumn: true, joiner: ', ' },
  { key: 'aadhaarNumber', label: 'Aadhaar Card', required: false, multiColumn: false },
  { key: 'panNumber', label: 'PAN Card', required: false, multiColumn: false },
  { key: 'gstNumber', label: 'GST Number', required: false, multiColumn: false },
  { key: 'services', label: 'Services', required: true, multiColumn: true, joiner: ', ' },
  { key: 'features', label: 'Features', required: true, multiColumn: true, joiner: ', ' },
  { key: 'status', label: 'Client Status', required: false, multiColumn: false },
];

export const RI_DESK_FIELD_MAP = new Map(
  RI_DESK_CLIENT_FIELDS.map((field) => [field.key, field])
);

const SECURITY_BLOCKED_HEADERS = new Set([
  'username',
  'user_name',
  'login',
  'loginid',
  'userid',
  'user',
  'password',
  'pass',
  'pwd',
  'userpassword',
  'loginpassword',
  'dbpassword',
  'db_password',
  'databasepassword',
  'dbpass',
  'dbpwd',
]);

// Rental / monetary columns that require explicit Admin selection when ambiguous
const AMBIGUOUS_RENTAL_ALIASES = new Set([
  'mmc',
  'newmmc',
  'difference',
  'finalprice',
  'price',
  'amount',
  'totalprice',
  'planamount',
  'fee',
  'rent',
  'rental',
]);

const EXPLICIT_RENTAL_ALIASES = new Set([
  'monthlyrental',
  'monthlyrent',
  'monthlyrentalrs',
  'monthlyrentalamount',
]);

const FIRST_NAME_ALIASES = new Set(['firstname', 'fname', 'givenname']);
const LAST_NAME_ALIASES = new Set(['lastname', 'lname', 'surname', 'familyname']);

const HEADER_ALIASES = {
  clientCode: [
    'clientcode',
    'customercode',
    'clientid',
    'code',
    'acctcode',
    'accountcode',
  ],
  companyName: [
    'companynamegst',
    'companyname',
    'company',
    'businessname',
    'firmname',
    'organization',
    'org',
    'shopname',
    'agencyname',
  ],
  name: [
    'clientname',
    'fullname',
    'name',
    'contactname',
    'contactperson',
    'contactpersonname',
    'personname',
    'customername',
    'ownername',
  ],
  mobileNumber: [
    'mobileno',
    'mobilenumber',
    'mobile',
    'primarymobile',
    'phonenumber',
    'phone',
    'contactnumber',
    'contactno',
    'cell',
    'tel',
  ],
  whatsappNumber: [
    'whatsappnumber',
    'whatsappno',
    'whatsapp',
    'wanumber',
    'whatsappmobile',
    'wa',
  ],
  email: ['email', 'emailaddress', 'emailid', 'mail'],
  website: ['website', 'websiteurl', 'web', 'url', 'site', 'domain'],
  state: ['state', 'statename', 'citystate', 'location', 'region'],
  registrationDate: [
    'registrationdate',
    'joindate',
    'joiningdate',
    'joineddate',
    'clientregistrationdate',
    'regdate',
    'clientsince',
    'startdate',
  ],
  address: [
    'addressgst',
    'officeaddress',
    'address',
    'fulladdress',
    'streetaddress',
    'registeredaddress',
  ],
  aadhaarNumber: [
    'aadhaarnumber',
    'aadhaarno',
    'aadhaarcard',
    'aadhaar',
    'adhaarno',
    'adhaarnumber',
    'adhaarcard',
    'adhaar',
    'aadharnumber',
    'aadharno',
    'aadharcard',
    'aadhar',
    'uidai',
  ],
  panNumber: ['pannumber', 'panno', 'pancard', 'pan'],
  gstNumber: ['gstin', 'gstnumber', 'gstno', 'gst'],
  services: ['services', 'service', 'subscribedservices', 'categories', 'category'],
  features: ['features', 'feature', 'activefeatures'],
  status: ['status', 'clientstatus', 'accountstatus'],
};

export function normalizeHeaderKey(key) {
  return String(key || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function isSecurityBlockedHeader(rawHeader) {
  const norm = normalizeHeaderKey(rawHeader);
  return Boolean(norm && SECURITY_BLOCKED_HEADERS.has(norm));
}

export function isRentalCandidateHeader(rawHeader) {
  const norm = normalizeHeaderKey(rawHeader);
  if (!norm) return false;
  return (
    EXPLICIT_RENTAL_ALIASES.has(norm) ||
    AMBIGUOUS_RENTAL_ALIASES.has(norm) ||
    norm.includes('mmc') ||
    norm.includes('rental') ||
    norm === 'finalprice'
  );
}

function resolveNamePartRole(rawHeader) {
  const norm = normalizeHeaderKey(rawHeader);
  if (FIRST_NAME_ALIASES.has(norm)) return 'first';
  if (LAST_NAME_ALIASES.has(norm)) return 'last';
  return null;
}

function resolveAutoMatchCandidate(rawHeader) {
  const norm = normalizeHeaderKey(rawHeader);
  if (!norm) return { field: '', priority: 0, role: null };
  if (isSecurityBlockedHeader(rawHeader)) {
    return { field: SECURITY_IGNORED_FIELD, priority: 1000, role: null };
  }

  const nameRole = resolveNamePartRole(rawHeader);
  if (nameRole) {
    return { field: 'name', priority: 90, role: nameRole };
  }

  if (EXPLICIT_RENTAL_ALIASES.has(norm)) {
    return { field: 'monthlyRental', priority: norm === 'monthlyrental' ? 100 : 85, role: 'explicitRental' };
  }

  if (AMBIGUOUS_RENTAL_ALIASES.has(norm)) {
    return { field: '', priority: 0, role: 'rentalCandidate' };
  }

  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = aliases.indexOf(norm);
    if (idx !== -1) {
      return {
        field,
        priority: 100 - idx,
        role: null,
      };
    }
  }

  return { field: '', priority: 0, role: null };
}

function maskSampleForDisplay(fieldKey, rawSample) {
  const s = String(rawSample ?? '').trim();
  if (!s) return '';
  if (fieldKey === 'aadhaarNumber') {
    const digits = s.replace(/\D/g, '');
    return digits.length > 4 ? `XXXX-XXXX-${digits.slice(-4)}` : 'XXXX';
  }
  if (fieldKey === 'panNumber') {
    const clean = s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return clean.length > 4 ? `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}` : 'XXXX';
  }
  return s;
}

function splitListField(value) {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((v) => String(v || '').trim()).filter(Boolean)));
  }
  return Array.from(
    new Set(
      String(value || '')
        .split(/[,;|]/)
        .map((v) => v.trim())
        .filter(Boolean)
    )
  );
}

const EMPTY_PLACEHOLDERS = new Set([
  '-',
  '--',
  '---',
  'na',
  'n/a',
  'n.a.',
  'nil',
  'none',
  'null',
  'undefined',
  'not available',
  'not applicable',
  'unregistered',
  'ur',
]);

const ZERO_DATE_STRINGS = new Set([
  '0',
  '00',
  '00-00-00',
  '00/00/00',
  '00-00-0000',
  '00/00/0000',
  '0000-00-00',
  '0000/00/00',
  '0000-00-00 00:00:00',
  '1970-01-01',
  '1899-12-30',
]);

const MONTH_INDEX_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function cleanOptionalPlaceholder(val) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (EMPTY_PLACEHOLDERS.has(s.toLowerCase())) return '';
  return s;
}

function buildValidYmd(year, month, day) {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeImportDate(raw) {
  if (raw === undefined || raw === null) return { valid: true, value: '' };

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { valid: false, value: '' };
    // Shift SheetJS/local-midnight UTC offsets (e.g. IST 18:29:59Z) safely onto their intended calendar day
    const adjusted = new Date(raw.getTime() + 6 * 3600000);
    const ymd = buildValidYmd(
      adjusted.getUTCFullYear(),
      adjusted.getUTCMonth() + 1,
      adjusted.getUTCDate()
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw === 0) return { valid: true, value: '' };
    if (raw < 1 || raw > 100000) return { valid: false, value: '' };
    const wholeDays = Math.floor(raw + 1e-6);
    const serialDate = new Date(Date.UTC(1899, 11, 30) + wholeDays * 86400000);
    const ymd = buildValidYmd(
      serialDate.getUTCFullYear(),
      serialDate.getUTCMonth() + 1,
      serialDate.getUTCDate()
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  const s = String(raw ?? '').trim();
  if (!s || EMPTY_PLACEHOLDERS.has(s.toLowerCase()) || ZERO_DATE_STRINGS.has(s.toLowerCase())) {
    return { valid: true, value: '' };
  }

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD with optional time & timezone
  const ymdTime = /^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (ymdTime) {
    const y = Number(ymdTime[1]);
    const m = Number(ymdTime[2]);
    const d = Number(ymdTime[3]);
    if (y === 0 && m === 0 && d === 0) return { valid: true, value: '' };
    const ymd = buildValidYmd(y, m, d);
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // Compact YYYYMMDD
  const compactYmd = /^(19\d{2}|20\d{2}|2100)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.exec(s);
  if (compactYmd) {
    const ymd = buildValidYmd(Number(compactYmd[1]), Number(compactYmd[2]), Number(compactYmd[3]));
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YY with optional time / AM-PM / TZ
  const dmy = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:[\s,T]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*(?:AM|PM))?(?:\s*(?:Z|GMT|UTC|[+-]\d{2}:?\d{2})?)?)?$/i.exec(
    s
  );
  if (dmy) {
    let day = Number(dmy[1]);
    let month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (day === 0 && month === 0) return { valid: true, value: '' };
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month > 12 && day <= 12) {
      [day, month] = [month, day];
    }
    const ymd = buildValidYmd(year, month, day);
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // DD-MMM-YYYY, 15th Jan 2026, 15/Jan/26 10:30 AM
  const dMonY = /^(\d{1,2})(?:st|nd|rd|th)?[\s\/.\-]+([A-Za-z]{3,9})[\s\/.,\-]+(\d{2,4})(?:[\s,T]+\d{1,2}:\d{2}.*)?$/i.exec(
    s
  );
  if (dMonY) {
    const day = Number(dMonY[1]);
    const month = MONTH_INDEX_MAP[dMonY[2].toLowerCase()];
    let year = Number(dMonY[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const ymd = month ? buildValidYmd(year, month, day) : null;
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // MMM DD, YYYY, January 15th 2026 11:00 PM
  const monDY = /^([A-Za-z]{3,9})[\s\/.\-]+(\d{1,2})(?:st|nd|rd|th)?(?:[\s,\/.\-]+)(\d{2,4})(?:[\s,T]+\d{1,2}:\d{2}.*)?$/i.exec(
    s
  );
  if (monDY) {
    const month = MONTH_INDEX_MAP[monDY[1].toLowerCase()];
    const day = Number(monDY[2]);
    let year = Number(monDY[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const ymd = month ? buildValidYmd(year, month, day) : null;
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // JS Date.prototype.toString() ("Thu Jan 15 2026 ...")
  const jsDateStr = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+([A-Za-z]{3,9})\s+(\d{1,2})\s+(\d{4})\b/i.exec(
    s
  );
  if (jsDateStr) {
    const month = MONTH_INDEX_MAP[jsDateStr[1].toLowerCase()];
    const day = Number(jsDateStr[2]);
    const year = Number(jsDateStr[3]);
    const ymd = month ? buildValidYmd(year, month, day) : null;
    if (ymd) return { valid: true, value: ymd };
  }

  // Numeric Excel serial string (possibly fractional datetime)
  if (/^\d{1,5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial === 0) return { valid: true, value: '' };
    if (Number.isFinite(serial) && serial >= 1 && serial <= 100000) {
      const wholeDays = Math.floor(serial + 1e-6);
      const serialDate = new Date(Date.UTC(1899, 11, 30) + wholeDays * 86400000);
      const ymd = buildValidYmd(
        serialDate.getUTCFullYear(),
        serialDate.getUTCMonth() + 1,
        serialDate.getUTCDate()
      );
      return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const ymd = buildValidYmd(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  return { valid: false, value: '' };
}

function normalizeImportMonetary(raw) {
  if (raw === undefined || raw === null) return { present: false, valid: false, value: 0 };
  const s = String(raw).trim();
  if (s === '') return { present: false, valid: false, value: 0 };
  const cleaned = s.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { present: true, valid: false, value: 0 };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100000000) {
    return { present: true, valid: false, value: 0 };
  }
  return { present: true, valid: true, value: Number(num.toFixed(2)) };
}

function normalizeWhatsAppCandidate(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function formatPreviewCellSample(val, targetField) {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const res = normalizeImportDate(val);
    return res.valid ? res.value : String(val);
  }
  if (targetField === 'registrationDate') {
    const res = normalizeImportDate(val);
    if (res.valid && res.value) return res.value;
  }
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (targetField === 'aadhaarNumber' || targetField === 'panNumber') {
    return maskSampleForDisplay(targetField, s);
  }
  return s;
}

/**
 * Analyzes spreadsheet headers & rows and computes intelligent initial column mappings
 * without mutating security-blocked credential fields or arbitrarily selecting Monthly Rental.
 */
export function analyzeSpreadsheetData(headers = [], rawRows = []) {
  const seenHeaders = new Map();
  const cleanHeaders = [];

  for (let i = 0; i < headers.length; i++) {
    const base = String(headers[i] ?? '').trim();
    if (!base) continue;
    const count = seenHeaders.get(base) || 0;
    seenHeaders.set(base, count + 1);
    const uniqueKey = count === 0 ? base : `${base} (${count + 1})`;
    cleanHeaders.push({ key: uniqueKey, label: base, index: i });
  }

  // Strip credential columns immediately from stored raw row copies
  const sanitizedRows = rawRows.map((rowObj, idx) => {
    const cleanRow = { _rowNumber: rowObj._rowNumber || idx + 2 };
    for (const h of cleanHeaders) {
      if (isSecurityBlockedHeader(h.label)) continue;
      cleanRow[h.key] = rowObj[h.key] ?? '';
    }
    return cleanRow;
  });

  // Collect best auto-match winner per single-target destination field
  const singleWinners = new Map();
  const candidatesByHeader = new Map();
  const rentalCandidates = [];
  let hasExplicitMonthlyRental = false;

  for (const h of cleanHeaders) {
    const match = resolveAutoMatchCandidate(h.label);
    candidatesByHeader.set(h.key, match);

    if (isRentalCandidateHeader(h.label)) {
      rentalCandidates.push(h.key);
      if (match.role === 'explicitRental') {
        hasExplicitMonthlyRental = true;
      }
    }

    if (
      match.field &&
      match.field !== SECURITY_IGNORED_FIELD &&
      (!RI_DESK_FIELD_MAP.get(match.field)?.multiColumn ||
        (match.field === 'name' && !match.role))
    ) {
      const prev = singleWinners.get(match.field);
      if (!prev || match.priority > prev.priority) {
        singleWinners.set(match.field, { headerKey: h.key, priority: match.priority });
      }
    }
  }

  const requiresRentalSelection =
    rentalCandidates.length > 1 ||
    (rentalCandidates.length >= 1 && !hasExplicitMonthlyRental);

  const initialMapping = {};
  const columnInfos = cleanHeaders.map((h) => {
    const match = candidatesByHeader.get(h.key);
    let autoField = '';

    if (match.field === SECURITY_IGNORED_FIELD) {
      autoField = SECURITY_IGNORED_FIELD;
    } else if (match.field === 'name') {
      if (match.role === 'first' || match.role === 'last') {
        autoField = 'name';
      } else {
        const hasFirstOrLast = cleanHeaders.some((other) => resolveNamePartRole(other.label));
        if (!hasFirstOrLast && singleWinners.get('name')?.headerKey === h.key) {
          autoField = 'name';
        }
      }
    } else if (match.field === 'monthlyRental') {
      autoField = requiresRentalSelection ? '' : h.key === singleWinners.get('monthlyRental')?.headerKey ? 'monthlyRental' : '';
    } else if (match.field) {
      if (RI_DESK_FIELD_MAP.get(match.field)?.multiColumn) {
        autoField = match.field;
      } else if (singleWinners.get(match.field)?.headerKey === h.key) {
        autoField = match.field;
      }
    }

    initialMapping[h.key] = autoField;

    let sampleValue = '';
    if (autoField === SECURITY_IGNORED_FIELD) {
      sampleValue = '[Excluded — Security Policy]';
    } else {
      for (const row of sanitizedRows) {
        const formatted = formatPreviewCellSample(row[h.key], autoField);
        if (formatted !== '') {
          sampleValue = formatted;
          break;
        }
      }
    }

    return {
      headerKey: h.key,
      sourceColumn: h.label,
      sampleValue,
      isSecurityBlocked: autoField === SECURITY_IGNORED_FIELD,
      isRentalCandidate: isRentalCandidateHeader(h.label),
      autoMatchedField: autoField,
      nameRole: match.role === 'first' || match.role === 'last' ? match.role : null,
    };
  });

  const hasSeparateWhatsappColumn = Object.values(initialMapping).includes('whatsappNumber');

  return {
    headers: cleanHeaders.map((h) => h.key),
    columnInfos,
    rawRows: sanitizedRows,
    initialMapping,
    rentalCandidates,
    hasSeparateWhatsappColumn,
    requiresRentalSelection,
  };
}

/**
 * Applies the selected columnMapping to rawRows, combines multi-column targets
 * (e.g., First Name + Last Name -> Client Name), and runs per-row validation.
 */
export function transformMappedRows(
  rawRows = [],
  columnMapping = {},
  {
    columnInfos = [],
    autoFillWhatsappFromMobile = true,
    defaultRegistrationDate = '',
    fallbackCompanyFromName = false,
    defaultServices = [],
    defaultFeatures = [],
    autoGenerateMissingCodes = false,
    existingClients = [],
  } = {}
) {
  const securityKeys = new Set(
    columnInfos.filter((c) => c.isSecurityBlocked).map((c) => c.headerKey)
  );
  const nameRoleMap = new Map(
    columnInfos.filter((c) => c.nameRole).map((c) => [c.headerKey, c.nameRole])
  );
  const displayNameKeys = columnInfos
    .filter((c) => {
      const norm = normalizeHeaderKey(c.label);
      return norm === 'displayname' || norm === 'tradename' || norm === 'firmname' || norm === 'businessname';
    })
    .map((c) => c.headerKey);

  const defaultRegCheck = defaultRegistrationDate
    ? normalizeImportDate(defaultRegistrationDate)
    : { valid: true, value: '' };
  const resolvedDefaultRegDate = defaultRegCheck.valid ? defaultRegCheck.value : '';
  const cleanDefaultServices = Array.isArray(defaultServices)
    ? Array.from(new Set(defaultServices.map((s) => String(s || '').trim()).filter(Boolean)))
    : splitListField(defaultServices);
  const cleanDefaultFeatures = Array.isArray(defaultFeatures)
    ? Array.from(new Set(defaultFeatures.map((s) => String(s || '').trim()).filter(Boolean)))
    : splitListField(defaultFeatures);

  const groupedHeaders = new Map();
  for (const [headerKey, targetField] of Object.entries(columnMapping)) {
    if (!targetField || targetField === SECURITY_IGNORED_FIELD || securityKeys.has(headerKey)) {
      continue;
    }
    if (!RI_DESK_FIELD_MAP.has(targetField)) continue;
    if (!groupedHeaders.has(targetField)) groupedHeaders.set(targetField, []);
    groupedHeaders.get(targetField).push(headerKey);
  }

  // Always order First Name before Last Name when combining into Client Name
  if (groupedHeaders.has('name')) {
    groupedHeaders.get('name').sort((a, b) => {
      const rank = (k) => (nameRoleMap.get(k) === 'first' ? 0 : nameRoleMap.get(k) === 'last' ? 2 : 1);
      return rank(a) - rank(b);
    });
  }

  const hasMappedWhatsapp = (groupedHeaders.get('whatsappNumber') || []).length > 0;
  const hasMappedRental = (groupedHeaders.get('monthlyRental') || []).length > 0;
  const usedAutoGenCodes = new Set();
  for (const existingClient of Array.isArray(existingClients) ? existingClients : []) {
    const c = String(existingClient?.clientCode || '').trim().toLowerCase();
    if (c) usedAutoGenCodes.add(c);
  }
  const codeHeaderKeys = groupedHeaders.get('clientCode') || [];
  const fileCodesForSeq = [];
  for (const rawRow of rawRows) {
    const rawCode = codeHeaderKeys
      .map((k) => cleanOptionalPlaceholder(rawRow?.[k]))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .slice(0, 64);
    if (rawCode) {
      usedAutoGenCodes.add(rawCode.toLowerCase());
      fileCodesForSeq.push(rawCode);
    }
  }
  let autoGenSeqNum =
    Math.max(
      extractMaxClientCodeNumber(existingClients),
      extractMaxClientCodeNumber(fileCodesForSeq)
    ) + 1;

  const allocateAutoCode = () => {
    while (true) {
      const candidate = formatSequentialClientCode(autoGenSeqNum++);
      const key = candidate.toLowerCase();
      if (!usedAutoGenCodes.has(key)) {
        usedAutoGenCodes.add(key);
        return candidate;
      }
    }
  };

  const parsedRows = [];

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = rawRow._rowNumber || idx + 2;

    let hasAnyValue = false;
    for (const [key, val] of Object.entries(rawRow)) {
      if (key === '_rowNumber' || securityKeys.has(key)) continue;
      if (String(val ?? '').trim() !== '') {
        hasAnyValue = true;
        break;
      }
    }
    if (!hasAnyValue) return;

    const extractJoinedString = (fieldKey, joiner = ' ') => {
      const keys = groupedHeaders.get(fieldKey) || [];
      const parts = keys
        .map((k) => {
          const v = rawRow[k];
          if (v instanceof Date && !Number.isNaN(v.getTime())) {
            const d = normalizeImportDate(v);
            return d.valid ? d.value : '';
          }
          return cleanOptionalPlaceholder(v);
        })
        .filter(Boolean);
      return parts.join(joiner).trim();
    };

    const getRawFirstValue = (fieldKey) => {
      const keys = groupedHeaders.get(fieldKey) || [];
      for (const k of keys) {
        const v = rawRow[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          return v;
        }
      }
      return '';
    };

    const rawSourceCode = extractJoinedString('clientCode', ' ').replace(/\s+/g, ' ').slice(0, 64);
    const missingSourceClientCode = !rawSourceCode;
    let clientCode = rawSourceCode;
    let autoGeneratedCode = false;
    if (missingSourceClientCode && autoGenerateMissingCodes) {
      clientCode = allocateAutoCode();
      autoGeneratedCode = true;
    }
    const rawCompanyName = extractJoinedString('companyName', ' ');
    const name = extractJoinedString('name', ' ');

    let companyName = rawCompanyName;
    if (!companyName && fallbackCompanyFromName) {
      let fallbackDisplayName = '';
      for (const dk of displayNameKeys) {
        const candidate = cleanOptionalPlaceholder(rawRow[dk]);
        if (candidate) {
          fallbackDisplayName = candidate;
          break;
        }
      }
      if (!fallbackDisplayName) {
        for (const [k, v] of Object.entries(rawRow)) {
          if (k === '_rowNumber' || securityKeys.has(k)) continue;
          const norm = normalizeHeaderKey(k);
          if (norm === 'displayname' || norm === 'tradename' || norm === 'firmname') {
            const candidate = cleanOptionalPlaceholder(v);
            if (candidate) {
              fallbackDisplayName = candidate;
              break;
            }
          }
        }
      }
      companyName = fallbackDisplayName || name;
    }

    const rawMobileField = cleanOptionalPlaceholder(getRawFirstValue('mobileNumber'));
    const primaryMobileVal = rawMobileField
      ? rawMobileField.split(/[,;\n|/]+/)[0].trim()
      : '';
    const mobileDigits = primaryMobileVal.replace(/\D/g, '');

    const rawWaVal = cleanOptionalPlaceholder(getRawFirstValue('whatsappNumber'));
    const primaryWaVal = rawWaVal ? rawWaVal.split(/[,;\n|/]+/)[0].trim() : '';
    let whatsappNumber = '';
    if (hasMappedWhatsapp) {
      // Explicit WhatsApp column: keep empty when blank for review
      whatsappNumber = primaryWaVal ? normalizeWhatsAppCandidate(primaryWaVal) : '';
    } else if (autoFillWhatsappFromMobile && mobileDigits) {
      const candidateWa = normalizeWhatsAppCandidate(mobileDigits);
      if (MOBILE_10_REGEX.test(candidateWa)) {
        whatsappNumber = candidateWa;
      }
    }

    const rawEmail = extractJoinedString('email', ' ');
    const email = rawEmail === '0' ? '' : rawEmail;
    const rawWebsite = extractJoinedString('website', ' ');
    const website = rawWebsite === '0' ? '' : rawWebsite;
    const state = extractJoinedString('state', ', ');
    const address = extractJoinedString('address', ', ');

    const rawRentalVal = getRawFirstValue('monthlyRental');
    const rentalCheck = hasMappedRental
      ? normalizeImportMonetary(rawRentalVal)
      : { present: false, valid: false, value: 0 };

    const rawRegDateVal = getRawFirstValue('registrationDate');
    const regDateCheck = normalizeImportDate(rawRegDateVal);
    const missingSourceRegDate = regDateCheck.valid && !regDateCheck.value;
    const registrationDate =
      regDateCheck.valid && regDateCheck.value
        ? regDateCheck.value
        : missingSourceRegDate
        ? resolvedDefaultRegDate
        : String(rawRegDateVal ?? '').trim();

    const cleanedAadhaarInput = cleanOptionalPlaceholder(getRawFirstValue('aadhaarNumber'));
    const rawAadhaar = cleanedAadhaarInput === '0' ? '' : cleanedAadhaarInput;
    const aadhaarHasBadChars = Boolean(rawAadhaar && /[^0-9\s-]/.test(rawAadhaar));
    const aadhaarNumber = rawAadhaar.replace(/\D/g, '');

    const cleanedPanInput = cleanOptionalPlaceholder(getRawFirstValue('panNumber'));
    const panNumber = (cleanedPanInput === '0' ? '' : cleanedPanInput)
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();

    const cleanedGstInput = cleanOptionalPlaceholder(getRawFirstValue('gstNumber'));
    const gstNumber = (cleanedGstInput === '0' ? '' : cleanedGstInput)
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();

    const sourceServices = Array.from(
      new Set(
        (groupedHeaders.get('services') || [])
          .flatMap((k) => splitListField(rawRow[k]))
          .map((s) => cleanOptionalPlaceholder(s))
          .filter(Boolean)
      )
    );
    const missingSourceServices = sourceServices.length === 0;
    const services =
      missingSourceServices && cleanDefaultServices.length > 0
        ? [...cleanDefaultServices]
        : sourceServices;

    const sourceFeatures = Array.from(
      new Set(
        (groupedHeaders.get('features') || [])
          .flatMap((k) => splitListField(rawRow[k]))
          .map((s) => cleanOptionalPlaceholder(s))
          .filter(Boolean)
      )
    );
    const missingSourceFeatures = sourceFeatures.length === 0;
    const features =
      missingSourceFeatures && cleanDefaultFeatures.length > 0
        ? [...cleanDefaultFeatures]
        : sourceFeatures;

    const rawStatus = extractJoinedString('status', ' ').toLowerCase();
    const status = rawStatus || 'active';

    const rowErrors = [];
    if (!clientCode) {
      rowErrors.push('Missing Client Code');
    } else if (!CLIENT_CODE_REGEX.test(clientCode)) {
      rowErrors.push('Invalid Client Code');
    }
    if (!companyName || companyName.length < 2) {
      rowErrors.push('Missing Company Name');
    }
    if (!name || name.length < 2) {
      rowErrors.push('Missing Client Name');
    }
    if (!mobileDigits || mobileDigits.length < 7 || mobileDigits.length > 15) {
      rowErrors.push('Invalid/Missing Mobile Number');
    }
    if (hasMappedWhatsapp && primaryWaVal && !MOBILE_10_REGEX.test(whatsappNumber)) {
      rowErrors.push('Invalid WhatsApp Number (must be 10 digits)');
    }
    if (email && !EMAIL_REGEX.test(email)) {
      rowErrors.push('Invalid Email Address');
    }
    if (website && !isValidWebsiteUrl(website)) {
      rowErrors.push('Invalid Website URL');
    }
    if (!hasMappedRental) {
      rowErrors.push('Monthly Rental column not mapped');
    } else if (!rentalCheck.present) {
      rowErrors.push('Missing Monthly Rental (₹)');
    } else if (!rentalCheck.valid) {
      rowErrors.push('Invalid Monthly Rental (₹)');
    }
    if (!regDateCheck.valid) {
      rowErrors.push('Invalid Registration Date');
    } else if (!registrationDate) {
      rowErrors.push('Missing Registration Date');
    }
    if (rawAadhaar && (aadhaarHasBadChars || !AADHAAR_REGEX.test(aadhaarNumber))) {
      rowErrors.push('Invalid Aadhaar Card (must be 12 digits)');
    }
    if (panNumber && !PAN_REGEX.test(panNumber)) {
      rowErrors.push('Invalid PAN Card');
    }
    if (gstNumber && !GST_REGEX.test(gstNumber)) {
      rowErrors.push('Invalid GST Number');
    }
    if (services.length === 0) {
      rowErrors.push('Missing Services');
    }
    if (features.length === 0) {
      rowErrors.push('Missing Features');
    }

    parsedRows.push({
      _rowNumber: rowNumber,
      _aadhaarMasked: maskSampleForDisplay('aadhaarNumber', aadhaarNumber),
      _panMasked: maskSampleForDisplay('panNumber', panNumber),
      _missingClientCode: missingSourceClientCode,
      _autoGeneratedCode: autoGeneratedCode,
      _missingCompanyName: !rawCompanyName,
      _missingRegDate: missingSourceRegDate,
      _missingServices: missingSourceServices,
      _missingFeatures: missingSourceFeatures,
      _rowErrors: rowErrors,
      _validationError: rowErrors.join('; '),
      clientCode,
      companyName,
      name,
      mobileNumber: mobileDigits,
      whatsappNumber,
      email,
      website,
      state,
      cityState: state,
      monthlyRental: rentalCheck.valid ? rentalCheck.value : 0,
      registrationDate,
      address,
      aadhaarNumber,
      panNumber,
      gstNumber,
      services,
      features,
      status,
    });
  });

  return parsedRows;
}

/**
 * Reads an uploaded .csv, .xlsx, .xls, or .ods file into headers & analyzed mapping metadata.
 */
export async function readClientSpreadsheetFile(file) {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  // Keep raw Excel numeric date serials (cellDates: false) to avoid local-timezone -1 day drift
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded file contains no worksheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });

  if (!Array.isArray(matrix) || matrix.length < 2) {
    throw new Error('The uploaded spreadsheet is empty or missing data rows.');
  }

  const rawHeaderRow = matrix[0] || [];
  const headerKeys = [];
  const seen = new Map();
  for (let colIdx = 0; colIdx < rawHeaderRow.length; colIdx++) {
    const label = String(rawHeaderRow[colIdx] ?? '').trim();
    if (!label) {
      headerKeys.push('');
      continue;
    }
    const count = seen.get(label) || 0;
    seen.set(label, count + 1);
    headerKeys.push(count === 0 ? label : `${label} (${count + 1})`);
  }

  const rawRows = [];
  for (let rowIdx = 1; rowIdx < matrix.length; rowIdx++) {
    const cells = matrix[rowIdx] || [];
    const obj = { _rowNumber: rowIdx + 1 };
    let hasValue = false;
    for (let colIdx = 0; colIdx < headerKeys.length; colIdx++) {
      const hKey = headerKeys[colIdx];
      if (!hKey || isSecurityBlockedHeader(hKey)) continue;
      const cell = cells[colIdx] ?? '';
      if (String(cell).trim() !== '') hasValue = true;
      obj[hKey] = cell;
    }
    if (hasValue) {
      rawRows.push(obj);
    }
  }

  if (rawRows.length === 0) {
    throw new Error('No non-empty client rows were found in the file.');
  }

  const analysis = analyzeSpreadsheetData(rawHeaderRow, rawRows);
  return {
    fileName: file.name,
    sheetName: firstSheetName,
    ...analysis,
  };
}

/**
 * Backward-compatible helper returning auto-mapped rows directly.
 */
export async function parseClientSpreadsheet(file) {
  const analysis = await readClientSpreadsheetFile(file);
  return transformMappedRows(analysis.rawRows, analysis.initialMapping, {
    columnInfos: analysis.columnInfos,
    autoFillWhatsappFromMobile: !analysis.hasSeparateWhatsappColumn,
  });
}

/**
 * Generates and triggers a download for a sample CSV or Excel template with the 16 standardized fields.
 */
export async function downloadClientTemplate(format = 'xlsx') {
  const XLSX = await import('xlsx');
  const sampleRows = [
    {
      clientCode: 'RC-1001',
      companyName: 'Sharma Recharge Hub',
      name: 'Rajesh Sharma',
      mobileNumber: '9876543210',
      whatsappNumber: '9876543210',
      email: 'rajesh@example.com',
      website: 'https://sharmarecharge.in',
      state: 'Gujarat',
      monthlyRental: 1500,
      registrationDate: '2026-01-15',
      address: '102 Sunrise Complex, CG Road',
      aadhaarNumber: '123456789012',
      panNumber: 'ABCDE1234F',
      gstNumber: '24ABCDE1234F1Z5',
      services: 'Recharge, DTH, Electricity',
      features: 'WhatsApp, Email',
      status: 'active',
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Clients');

  if (format === 'csv') {
    XLSX.writeFile(workbook, 'RI-Desk-Clients-Template.csv', { bookType: 'csv' });
  } else {
    XLSX.writeFile(workbook, 'RI-Desk-Clients-Template.xlsx', { bookType: 'xlsx' });
  }
}

function sanitizeSpreadsheetCell(value) {
  const s = String(value ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/**
 * Exports an array of client objects to an Excel (.xlsx) or CSV (.csv) file with masked sensitive KYC.
 */
export async function exportClientsSpreadsheet(clientsList = [], format = 'xlsx') {
  if (!Array.isArray(clientsList) || clientsList.length === 0) {
    throw new Error('No clients available to download.');
  }

  const XLSX = await import('xlsx');
  const rows = clientsList.map((client) => ({
    clientCode: sanitizeSpreadsheetCell(client.clientCode || ''),
    companyName: sanitizeSpreadsheetCell(client.companyName || ''),
    name: sanitizeSpreadsheetCell(client.name || ''),
    mobileNumber: sanitizeSpreadsheetCell(client.mobileNumber || ''),
    whatsappNumber: sanitizeSpreadsheetCell(client.whatsappNumber || ''),
    email: sanitizeSpreadsheetCell(client.email || ''),
    website: sanitizeSpreadsheetCell(client.website || ''),
    state: sanitizeSpreadsheetCell(client.state || client.cityState || ''),
    monthlyRental: Number(client.monthlyRental) || 0,
    registrationDate: sanitizeSpreadsheetCell(client.registrationDate || ''),
    address: sanitizeSpreadsheetCell(client.address || ''),
    aadhaarCard: sanitizeSpreadsheetCell(client.aadhaarMasked || client.aadhaarNumber || ''),
    panCard: sanitizeSpreadsheetCell(client.panMasked || client.panNumber || ''),
    gstNumber: sanitizeSpreadsheetCell(client.gstNumber || ''),
    services: sanitizeSpreadsheetCell(Array.isArray(client.services) ? client.services.join(', ') : ''),
    features: sanitizeSpreadsheetCell(Array.isArray(client.features) ? client.features.join(', ') : ''),
    status: sanitizeSpreadsheetCell(client.status || 'active'),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Clients');

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === 'csv') {
    XLSX.writeFile(workbook, `RI-Desk-Clients-${dateTag}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(workbook, `RI-Desk-Clients-${dateTag}.xlsx`, { bookType: 'xlsx' });
  }
}
