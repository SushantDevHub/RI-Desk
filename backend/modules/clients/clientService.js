import { EMAIL_REGEX, cleanBoundedStringArray } from '../../utils/inputValidation.js';

export const AADHAAR_REGEX = /^\d{12}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const MOBILE_10_REGEX = /^\d{10}$/;
export const CLIENT_CODE_REGEX = /^[a-zA-Z0-9._\-\/ #():&]{1,64}$/;

const EMPTY_PLACEHOLDERS = new Set([
  'na',
  'n/a',
  'nil',
  'none',
  'null',
  'nan',
  '-',
  '--',
  '---',
  'not available',
  'unregistered',
]);

const ZERO_DATE_STRINGS = new Set([
  '0',
  '0000-00-00',
  '00-00-0000',
  '00/00/0000',
  '0000/00/00',
]);

const MONTH_INDEX_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function cleanOptionalPlaceholder(raw, { treatZeroAsEmpty = false } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (EMPTY_PLACEHOLDERS.has(lower)) return '';
  if (treatZeroAsEmpty && lower === '0') return '';
  return s;
}

const FORBIDDEN_CREDENTIAL_KEYS = new Set([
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

function normalizeFieldKey(key) {
  return String(key || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
}

export function stripForbiddenCredentialKeys(obj = {}) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    const norm = normalizeFieldKey(key);
    const normCompact = norm.replace(/_/g, '');
    if (
      FORBIDDEN_CREDENTIAL_KEYS.has(norm) ||
      FORBIDDEN_CREDENTIAL_KEYS.has(normCompact)
    ) {
      continue;
    }
    cleaned[key] = value;
  }
  return cleaned;
}

export function maskAadhaar(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return 'XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(raw) {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!clean) return '';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export function isMaskedPlaceholder(value) {
  const s = String(value || '').trim().toUpperCase();
  return /^XXXX-XXXX-\d{4}$/.test(s) || /^X{5,}[A-Z0-9]{4}$/.test(s) || s === 'XXXX';
}

export function redactClientForViewer(
  client,
  { isAdmin = false, includeRawKyc = false } = {}
) {
  if (!client || typeof client !== 'object') return client;
  const safe = stripForbiddenCredentialKeys(client);
  const rawAadhaar = String(safe.aadhaarNumber || '').trim();
  const rawPan = String(safe.panNumber || '').trim().toUpperCase();
  const aadhaarMasked = maskAadhaar(rawAadhaar);
  const panMasked = maskPan(rawPan);

  if (!isAdmin) {
    return {
      ...safe,
      aadhaarNumber: '',
      panNumber: '',
      aadhaarMasked: '',
      panMasked: '',
      hasAadhaar: false,
      hasPan: false,
    };
  }

  return {
    ...safe,
    aadhaarNumber: includeRawKyc ? rawAadhaar : aadhaarMasked,
    panNumber: includeRawKyc ? rawPan : panMasked,
    aadhaarMasked,
    panMasked,
    hasAadhaar: Boolean(rawAadhaar),
    hasPan: Boolean(rawPan),
  };
}

export function normalizeClientCode(raw = '') {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 64);
}

export function validateClientCode(raw, { required = false } = {}) {
  const code = normalizeClientCode(raw);
  if (!code) {
    if (required) {
      return { valid: false, error: 'Client Code is required.' };
    }
    return { valid: true, value: '' };
  }
  if (!CLIENT_CODE_REGEX.test(code)) {
    return {
      valid: false,
      error: 'Client Code may only contain letters, numbers, spaces, ., _, -, and / (max 64 chars).',
    };
  }
  return { valid: true, value: code };
}

export function extractStateFromCityState(cityState = '') {
  const raw = String(cityState || '').trim();
  if (!raw) return '';
  const commaIdx = raw.indexOf(',');
  return commaIdx === -1 ? raw : raw.slice(commaIdx + 1).trim();
}

export function normalizeStateValue(rawState, rawCityState) {
  if (rawState !== undefined && rawState !== null) {
    const state = String(rawState).trim().slice(0, 120);
    const cityState =
      rawCityState !== undefined && rawCityState !== null && String(rawCityState).trim()
        ? String(rawCityState).trim().slice(0, 255)
        : state;
    return { state, cityState };
  }
  const cityState = String(rawCityState || '').trim().slice(0, 255);
  return {
    state: extractStateFromCityState(cityState).slice(0, 120),
    cityState,
  };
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

export function sanitizeRegistrationDate(raw = '', { flexible = false } = {}) {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { valid: false, value: '' };
    const safe = new Date(raw.getTime() + 6 * 3600000);
    const ymd = buildValidYmd(safe.getUTCFullYear(), safe.getUTCMonth() + 1, safe.getUTCDate());
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  if (typeof raw === 'number' && flexible && Number.isFinite(raw)) {
    if (raw === 0) return { valid: true, value: '' };
    if (raw < 1 || raw > 100000) return { valid: false, value: '' };
    const serialDays = Math.floor(raw + 1e-6);
    const serialDate = new Date(Date.UTC(1899, 11, 30) + serialDays * 86400000);
    const ymd = buildValidYmd(
      serialDate.getUTCFullYear(),
      serialDate.getUTCMonth() + 1,
      serialDate.getUTCDate()
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  const s = String(raw ?? '').replace(/\u00A0/g, ' ').trim();
  if (!s) return { valid: true, value: '' };
  if (flexible && (EMPTY_PLACEHOLDERS.has(s.toLowerCase()) || ZERO_DATE_STRINGS.has(s))) {
    return { valid: true, value: '' };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [year, month, day] = s.split('-').map(Number);
    const ymd = buildValidYmd(year, month, day);
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  if (!flexible) {
    return { valid: false, value: '' };
  }

  // Year-first formats (ISO, YYYY/MM/DD, YYYY.MM.DD with optional time)
  const ymdMatch = /^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (ymdMatch) {
    const ymd = buildValidYmd(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]),
      Number(ymdMatch[3])
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // Compact YYYYMMDD
  const compactMatch = /^(\d{4})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.exec(s);
  if (compactMatch) {
    const ymd = buildValidYmd(
      Number(compactMatch[1]),
      Number(compactMatch[2]),
      Number(compactMatch[3])
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // Day/Month/Year or Month/Day/Year with optional time & AM/PM
  const dmyMatch =
    /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]\.?m\.?)?(?:\s*(?:utc|ist|gmt|[+-]\d{2}:?\d{2})?)?)?$/i.exec(
      s
    );
  if (dmyMatch) {
    let day = Number(dmyMatch[1]);
    let month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month > 12 && day <= 12) {
      [day, month] = [month, day];
    }
    const ymd = buildValidYmd(year, month, day);
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  // Named month: "15-Jan-26", "15 Jan 2026 10:30 AM", "15th Jan, 2026"
  const dayMonthWord =
    /^(\d{1,2})(?:st|nd|rd|th)?[\s,\/.\-]+([a-z]{3,9})[\s,\/.\-]+(\d{2,4})(?:\s+.*)?$/i.exec(s);
  if (dayMonthWord) {
    const day = Number(dayMonthWord[1]);
    const month = MONTH_INDEX_MAP[dayMonthWord[2].toLowerCase()];
    let year = Number(dayMonthWord[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month) {
      const ymd = buildValidYmd(year, month, day);
      return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
    }
  }

  // Named month first: "Jan 15, 2026 10:30 AM"
  const monthWordDay =
    /^([a-z]{3,9})[\s,\/.\-]+(\d{1,2})(?:st|nd|rd|th)?[\s,\/.\-]+(\d{2,4})(?:\s+.*)?$/i.exec(s);
  if (monthWordDay) {
    const month = MONTH_INDEX_MAP[monthWordDay[1].toLowerCase()];
    const day = Number(monthWordDay[2]);
    let year = Number(monthWordDay[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month) {
      const ymd = buildValidYmd(year, month, day);
      return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
    }
  }

  // Year first named month: "2026-Jan-15"
  const yearMonthWord =
    /^(\d{4})[\s,\/.\-]+([a-z]{3,9})[\s,\/.\-]+(\d{1,2})(?:[T\s]+.*)?$/i.exec(s);
  if (yearMonthWord) {
    const year = Number(yearMonthWord[1]);
    const month = MONTH_INDEX_MAP[yearMonthWord[2].toLowerCase()];
    const day = Number(yearMonthWord[3]);
    if (month) {
      const ymd = buildValidYmd(year, month, day);
      return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
    }
  }

  // Excel serial number string (e.g. "46037" or "46037.5416")
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (Number.isFinite(serial) && serial >= 1 && serial <= 100000) {
      const serialDays = Math.floor(serial + 1e-6);
      const serialDate = new Date(Date.UTC(1899, 11, 30) + serialDays * 86400000);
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
    const safe = new Date(parsed.getTime() + 1000);
    const ymd = buildValidYmd(
      safe.getFullYear(),
      safe.getMonth() + 1,
      safe.getDate()
    );
    return ymd ? { valid: true, value: ymd } : { valid: false, value: '' };
  }

  return { valid: false, value: '' };
}

export function sanitizeWebsiteUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return { valid: true, value: '' };
  if (s.length > 500) return { valid: false, value: '' };
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return { valid: false, value: '' };
  }
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, value: '' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, value: '' };
    }
    return { valid: true, value: s };
  } catch {
    return { valid: false, value: '' };
  }
}

export function normalizeIndianPhoneDigits(raw = '', { maxDigits = 15 } = {}) {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, maxDigits);
  return digits;
}

export function normalizeWhatsAppDigits(raw = '') {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function parseKycTaxFields({ aadhaarNumber, panNumber, gstNumber }) {
  const rawAadhaar =
    aadhaarNumber !== undefined ? String(aadhaarNumber ?? '').trim() : undefined;
  if (rawAadhaar && /[^0-9\s-]/.test(rawAadhaar)) {
    return { error: 'Aadhaar Card must contain only digits.' };
  }
  const aadhaar =
    rawAadhaar !== undefined ? rawAadhaar.replace(/\D/g, '') : undefined;
  const pan =
    panNumber !== undefined
      ? String(panNumber || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
      : undefined;
  const gst =
    gstNumber !== undefined
      ? String(gstNumber || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
      : undefined;

  if (aadhaar && !AADHAAR_REGEX.test(aadhaar)) {
    return { error: 'Aadhaar Card must contain exactly 12 digits.' };
  }
  if (pan && !PAN_REGEX.test(pan)) {
    return { error: 'Enter a valid 10-character PAN number (e.g. ABCDE1234F).' };
  }
  if (gst && !GST_REGEX.test(gst)) {
    return { error: 'Enter a valid 15-character GST number (e.g. 24ABCDE1234F1Z5).' };
  }

  return { aadhaar, pan, gst };
}

export function normalizeMonetaryAmount(raw) {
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

export function validateCreateOrImportClientRow(
  rawInput = {},
  { flexibleDate = false, requireClientCode = false } = {}
) {
  const raw = stripForbiddenCredentialKeys(rawInput);
  const errors = [];

  const codeCheck = validateClientCode(raw.clientCode, { required: requireClientCode });
  if (!codeCheck.valid) errors.push(codeCheck.error);

  const companyName = typeof raw.companyName === 'string' || typeof raw.companyName === 'number'
    ? String(raw.companyName).trim()
    : '';
  if (!companyName || companyName.length < 2 || companyName.length > 150) {
    errors.push('Company Name is required (2–150 characters).');
  }

  const name = typeof raw.name === 'string' || typeof raw.name === 'number'
    ? String(raw.name).trim()
    : '';
  if (!name || name.length < 2 || name.length > 150) {
    errors.push('Client Name is required (2–150 characters).');
  }

  const trimmedMobileRaw =
    typeof raw.mobileNumber === 'string' || typeof raw.mobileNumber === 'number'
      ? String(raw.mobileNumber).trim()
      : '';
  const trimmedMobile = flexibleDate
    ? trimmedMobileRaw.split(/[,;\n|/]+/)[0]?.trim() || trimmedMobileRaw
    : trimmedMobileRaw;
  const mobileDigits = normalizeIndianPhoneDigits(trimmedMobile);
  if (!trimmedMobile || mobileDigits.length < 7 || mobileDigits.length > 15) {
    errors.push('Valid Mobile Number (7–15 digits) is required.');
  }

  const waRaw =
    typeof raw.whatsappNumber === 'string' || typeof raw.whatsappNumber === 'number'
      ? cleanOptionalPlaceholder(
          flexibleDate
            ? String(raw.whatsappNumber).split(/[,;\n|/]+/)[0]
            : raw.whatsappNumber,
          { treatZeroAsEmpty: true }
        )
      : '';
  const waDigits = normalizeWhatsAppDigits(waRaw);
  if (waRaw && !MOBILE_10_REGEX.test(waDigits)) {
    errors.push('WhatsApp Number must contain 10 digits.');
  }

  const email =
    typeof raw.email === 'string'
      ? cleanOptionalPlaceholder(raw.email, { treatZeroAsEmpty: true })
      : '';
  if (email && (!EMAIL_REGEX.test(email) || email.length > 150)) {
    errors.push('Enter a valid Email Address.');
  }

  const websiteRaw =
    typeof raw.website === 'string'
      ? cleanOptionalPlaceholder(raw.website, { treatZeroAsEmpty: true })
      : '';
  const websiteCheck = sanitizeWebsiteUrl(websiteRaw);
  if (!websiteCheck.valid) {
    errors.push('Enter a valid HTTP/HTTPS Website URL.');
  }

  const { state, cityState } = normalizeStateValue(
    cleanOptionalPlaceholder(raw.state),
    raw.cityState !== undefined ? cleanOptionalPlaceholder(raw.cityState) : undefined
  );
  if (state.length > 120) {
    errors.push('State cannot exceed 120 characters.');
  }

  const rentalCheck = normalizeMonetaryAmount(raw.monthlyRental);
  if (!rentalCheck.present) {
    errors.push('Monthly Rental (₹) is required.');
  } else if (!rentalCheck.valid) {
    errors.push('Monthly Rental (₹) must be a valid amount between 0 and 10,00,00,000.');
  }

  const regDateCheck = sanitizeRegistrationDate(raw.registrationDate, { flexible: flexibleDate });
  if (!regDateCheck.valid || !regDateCheck.value) {
    errors.push('Valid Registration Date is required.');
  }

  const address =
    raw.address !== undefined && raw.address !== null
      ? cleanOptionalPlaceholder(raw.address)
      : '';
  if (address.length > 500) {
    errors.push('Office Address cannot exceed 500 characters.');
  }

  const rawAadhaarClean = cleanOptionalPlaceholder(raw.aadhaarNumber ?? '', {
    treatZeroAsEmpty: true,
  });
  const rawPanClean = cleanOptionalPlaceholder(raw.panNumber ?? '', {
    treatZeroAsEmpty: true,
  });
  const rawGstClean = cleanOptionalPlaceholder(raw.gstNumber ?? '', {
    treatZeroAsEmpty: true,
  });

  if (isMaskedPlaceholder(rawAadhaarClean) || isMaskedPlaceholder(rawPanClean)) {
    errors.push('Masked KYC placeholder cannot be saved.');
  }
  const kycCheck = parseKycTaxFields({
    aadhaarNumber: rawAadhaarClean,
    panNumber: rawPanClean,
    gstNumber: rawGstClean,
  });
  if (kycCheck.error) {
    errors.push(kycCheck.error);
  }

  const cleanedServices = cleanBoundedStringArray(raw.services, { maxItems: 100, maxItemLength: 100 });
  const cleanedFeatures = cleanBoundedStringArray(raw.features, { maxItems: 100, maxItemLength: 100 });
  if (cleanedServices.length === 0) {
    errors.push('At least one Service is required.');
  }
  if (cleanedFeatures.length === 0) {
    errors.push('At least one Feature is required.');
  }

  return {
    valid: errors.length === 0,
    errors,
    error: errors[0] || '',
    normalized: {
      clientCode: codeCheck.value || '',
      companyName,
      name,
      mobileNumber: flexibleDate ? mobileDigits : trimmedMobile,
      mobileDigits,
      whatsappNumber: waDigits,
      email,
      website: websiteCheck.value,
      state,
      cityState,
      monthlyRental: rentalCheck.valid ? rentalCheck.value : 0,
      registrationDate: regDateCheck.value,
      address,
      aadhaarNumber: kycCheck.aadhaar || '',
      panNumber: kycCheck.pan || '',
      gstNumber: kycCheck.gst || '',
      services: cleanedServices,
      features: cleanedFeatures,
      status: raw.status,
    },
  };
}
