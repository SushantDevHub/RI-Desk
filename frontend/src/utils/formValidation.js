export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MOBILE_10_REGEX = /^\d{10}$/;
export const AADHAAR_REGEX = /^\d{12}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function sanitizeAlphanumericUpper(value, maxLength = 15) {
  return String(value ?? '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, maxLength);
}

export function firstErrorMessage(errors = {}) {
  const vals = Object.values(errors).filter(Boolean);
  return vals.length > 0 ? vals[0] : '';
}

export function isConfirmKeywordMatched(value, requiredWord = 'delete') {
  return (
    String(value ?? '').trim().toLowerCase() ===
    String(requiredWord ?? 'delete').trim().toLowerCase()
  );
}

export function isDeleteConfirmMatched(value) {
  return isConfirmKeywordMatched(value, 'delete');
}

export const INDIA_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export function normalizeStateName(value = '') {
  return String(value || '')
    .toLowerCase()
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeClientStatus(value) {
  const norm = String(value || 'active').trim().toLowerCase();
  return norm || 'active';
}

export function getClientStatusLabel(value, customOptions = null) {
  const norm = normalizeClientStatus(value);
  if (Array.isArray(customOptions)) {
    const customMatch = customOptions.find((opt) => opt.value === norm);
    if (customMatch?.label) return customMatch.label;
  }
  return norm
    .split('-')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

export function toggleSelectionItem(list = [], item) {
  const current = Array.isArray(list) ? list : [];
  const val = String(item || '').trim();
  if (!val) return current;
  return current.includes(val)
    ? current.filter((entry) => entry !== val)
    : [...current, val];
}

export function matchesClientSearch(client = {}, query = '', formattedRegDate = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;

  const searchableValues = [
    client.id,
    client.companyName,
    client.name,
    client.mobileNumber,
    client.whatsappNumber,
    client.email,
    client.website,
    client.address,
    client.monthlyRental,
    client.registrationDate,
    formattedRegDate,
    client.aadhaarNumber,
    client.panNumber,
    client.gstNumber,
  ];

  return searchableValues.some((val) =>
    String(val ?? '').toLowerCase().includes(q)
  );
}

export function sanitizeDigits(value, maxLength = 15) {
  return String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, maxLength);
}

export function isValidEmail(value) {
  const s = String(value || '').trim();
  return s.length > 0 && s.length <= 150 && EMAIL_REGEX.test(s);
}

export function splitCityState(cityState = '') {
  const raw = String(cityState || '').trim();
  if (!raw) {
    return { city: '', state: '' };
  }
  const commaIdx = raw.indexOf(',');
  if (commaIdx === -1) {
    return { city: raw, state: '' };
  }
  return {
    city: raw.slice(0, commaIdx).trim(),
    state: raw.slice(commaIdx + 1).trim(),
  };
}

export function extractClientState(cityState = '') {
  const raw = String(cityState || '').trim();
  if (!raw) return '';
  const commaIdx = raw.indexOf(',');
  return commaIdx === -1 ? raw : raw.slice(commaIdx + 1).trim();
}

export function joinCityState(city = '', state = '') {
  const cleanCity = String(city || '').trim();
  const cleanState = String(state || '').trim();
  if (cleanCity && cleanState) {
    return `${cleanCity}, ${cleanState}`;
  }
  return cleanCity || cleanState;
}

export function isValidCalendarDate(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [year, month, day] = s.split('-').map(Number);
  if (year < 1900 || year > 2100) return false;
  const d = new Date(year, month - 1, day);
  return (
    d.getFullYear() === year &&
    d.getMonth() + 1 === month &&
    d.getDate() === day
  );
}

export function isValidWebsiteUrl(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if (s.length > 500) return false;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return false;
  }
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function validateLoginForm({ mobileNumber, password }) {
  const errors = {};
  const mobile = String(mobileNumber || '').trim();

  if (!mobile) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (!MOBILE_10_REGEX.test(mobile)) {
    errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
  }

  if (!password || typeof password !== 'string') {
    errors.password = 'Password is required.';
  } else if (password.length > 128) {
    errors.password = 'Password cannot exceed 128 characters.';
  }

  return errors;
}

export function validateForgotPasswordForm({ email }) {
  const errors = {};
  const cleanEmail = String(email || '').trim();

  if (!cleanEmail) {
    errors.email = 'Please enter your registered email address.';
  } else if (!isValidEmail(cleanEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  return errors;
}

export function validateChangePasswordForm({
  currentPassword,
  newPassword,
  confirmPassword,
}) {
  const errors = {};
  const curr = String(currentPassword || '');
  const nextPwd = String(newPassword || '');
  const conf = String(confirmPassword || '');

  if (!curr.trim()) {
    errors.currentPassword = 'Current password is required.';
  }

  if (!nextPwd) {
    errors.newPassword = 'New password is required.';
  } else if (nextPwd.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters.';
  } else if (nextPwd.length > 128) {
    errors.newPassword = 'New password cannot exceed 128 characters.';
  } else if (curr && nextPwd === curr) {
    errors.newPassword = 'New password must be different from your current password.';
  }

  if (!conf) {
    errors.confirmPassword = 'Please confirm your new password.';
  } else if (nextPwd && conf !== nextPwd) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

export function validateChangePinForm({
  currentPassword,
  newPin,
  confirmPin,
}) {
  const errors = {};
  const curr = String(currentPassword || '');
  const cleanPin = String(newPin || '').trim();
  const cleanConfirm = String(confirmPin || '').trim();

  if (!curr.trim()) {
    errors.currentPassword = 'Current password is required.';
  } else if (curr.length > 128) {
    errors.currentPassword = 'Current password cannot exceed 128 characters.';
  }

  if (!cleanPin) {
    errors.newPin = 'New security PIN is required.';
  } else if (!/^\d+$/.test(cleanPin)) {
    errors.newPin = 'Security PIN must contain digits only.';
  } else if (!/^\d{4,6}$/.test(cleanPin)) {
    errors.newPin = 'New security PIN must be 4 to 6 numeric digits.';
  }

  if (!cleanConfirm) {
    errors.confirmPin = 'Please confirm your new security PIN.';
  } else if (cleanPin && cleanConfirm !== cleanPin) {
    errors.confirmPin = 'Security PINs do not match.';
  }

  return errors;
}

export function validateEmployeeForm(
  data = {},
  { requirePassword = true } = {}
) {
  const errors = {};
  const name = String(data.name || '').trim();
  const email = String(data.email || '').trim();
  const mobile = String(data.mobileNumber || '').trim();
  const designation = String(data.designation || '').trim();
  const password = String(data.password || '');
  const confirmPassword = String(data.confirmPassword || '');

  if (!name) {
    errors.name = 'Employee full name is required.';
  } else if (name.length < 2 || name.length > 100) {
    errors.name = 'Name must be between 2 and 100 characters.';
  }

  if (!email) {
    errors.email = 'Email address is required.';
  } else if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!mobile) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (!MOBILE_10_REGEX.test(mobile)) {
    errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
  }

  if (designation.length > 100) {
    errors.designation = 'Designation cannot exceed 100 characters.';
  }

  const checkPwd = requirePassword || password.length > 0 || confirmPassword.length > 0;
  if (checkPwd) {
    if (!password) {
      errors.password = 'Password is required.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (password.length > 128) {
      errors.password = 'Password cannot exceed 128 characters.';
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Confirm password is required.';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }
  }

  return errors;
}

export function validateClientForm(data = {}, { requireAll = true } = {}) {
  const errors = {};
  const companyName = String(data.companyName || '').trim();
  const name = String(data.name || '').trim();
  const mobileRaw = String(data.mobileNumber || '').trim();
  const mobileDigits = mobileRaw.replace(/\D/g, '');
  const waRaw = String(data.whatsappNumber || '').trim();
  const email = String(data.email || '').trim();
  const website = String(data.website || '').trim();
  const city = String(data.city || '').trim();
  const state = String(data.state || '').trim();
  const cityState =
    data.city !== undefined || data.state !== undefined
      ? joinCityState(city, state)
      : String(data.cityState || '').trim();
  const address = String(data.address || '').trim();
  const services = Array.isArray(data.services) ? data.services.filter(Boolean) : [];
  const features = Array.isArray(data.features) ? data.features.filter(Boolean) : [];
  const rentalRaw =
    data.monthlyRental !== undefined && data.monthlyRental !== null
      ? String(data.monthlyRental).trim()
      : '';
  const regDateRaw =
    data.registrationDate !== undefined && data.registrationDate !== null
      ? String(data.registrationDate).trim()
      : '';

  if (!companyName) {
    errors.companyName = 'Company name is required.';
  } else if (companyName.length < 2 || companyName.length > 150) {
    errors.companyName = 'Company name must be between 2 and 150 characters.';
  }

  if (!name) {
    errors.name = 'Client contact person name is required.';
  } else if (name.length < 2 || name.length > 150) {
    errors.name = 'Client name must be between 2 and 150 characters.';
  }

  if (!mobileRaw) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (mobileDigits.length < 7 || mobileDigits.length > 15) {
    errors.mobileNumber = 'Enter a valid mobile number (7–15 digits).';
  }

  if (requireAll && !waRaw) {
    errors.whatsappNumber = 'WhatsApp number is required.';
  } else if (waRaw && !MOBILE_10_REGEX.test(waRaw)) {
    errors.whatsappNumber = 'Enter a valid 10-digit WhatsApp number.';
  }

  if (requireAll && !email) {
    errors.email = 'Email address is required.';
  } else if (email && !isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (requireAll && !website) {
    errors.website = 'Website URL is required.';
  } else if (website && !isValidWebsiteUrl(website)) {
    errors.website = 'Enter a valid website URL (e.g. https://company.com).';
  }

  if (city.length > 74) {
    errors.city = 'City cannot exceed 74 characters.';
  }

  if (requireAll && !state) {
    errors.state = 'State is required.';
  } else if (state.length > 74) {
    errors.state = 'State cannot exceed 74 characters.';
  }

  if (cityState.length > 150) {
    errors.cityState = 'City / State cannot exceed 150 characters.';
  }

  if (requireAll && !address) {
    errors.address = 'Office address is required.';
  } else if (address.length > 500) {
    errors.address = 'Office address cannot exceed 500 characters.';
  }

  if (requireAll && rentalRaw === '') {
    errors.monthlyRental = 'Monthly rental is required.';
  } else if (rentalRaw !== '') {
    const rental = Number(data.monthlyRental);
    if (!Number.isFinite(rental) || rental < 0 || rental > 100000000) {
      errors.monthlyRental = 'Monthly rental must be a valid amount between ₹0 and ₹10,00,00,000.';
    }
  }

  if (requireAll && regDateRaw === '') {
    errors.registrationDate = 'Client registration date is required.';
  } else if (regDateRaw !== '' && !isValidCalendarDate(data.registrationDate)) {
    errors.registrationDate = 'Please enter a valid registration date.';
  }

  const aadhaarRaw = String(data.aadhaarNumber || '').trim();
  const panRaw = String(data.panNumber || '').trim().toUpperCase();
  const gstRaw = String(data.gstNumber || '').trim().toUpperCase();

  if (requireAll && !aadhaarRaw) {
    errors.aadhaarNumber = 'Aadhaar number is required.';
  } else if (aadhaarRaw && !AADHAAR_REGEX.test(aadhaarRaw)) {
    errors.aadhaarNumber = 'Enter a valid 12-digit Aadhaar number.';
  }

  if (requireAll && !panRaw) {
    errors.panNumber = 'PAN number is required.';
  } else if (panRaw && !PAN_REGEX.test(panRaw)) {
    errors.panNumber = 'Enter a valid 10-character PAN number (e.g. ABCDE1234F).';
  }

  if (requireAll && !gstRaw) {
    errors.gstNumber = 'GST number is required.';
  } else if (gstRaw && !GST_REGEX.test(gstRaw)) {
    errors.gstNumber = 'Enter a valid 15-character GST number (e.g. 24ABCDE1234F1Z5).';
  }

  if (requireAll && services.length === 0) {
    errors.services = 'Please select a service.';
  }

  if (requireAll && features.length === 0) {
    errors.features = 'Please select a feature.';
  }

  return errors;
}

export function validateTicketFields(ticket = {}) {
  const errors = {};
  const clientName = String(ticket.client || ticket.customer || '').trim();
  const mobile = String(ticket.clientMobile || ticket.customerMobile || '').trim();
  const email = String(ticket.clientEmail || ticket.customerEmail || ticket.email || '').trim();
  const category = String(ticket.category || '').trim();
  const description = String(ticket.description || '').trim();
  const priority = String(ticket.priority || '').trim();
  const status = String(ticket.status || '').trim();

  if (!clientName) {
    errors.client = 'Client name is required.';
  } else if (clientName.length < 2 || clientName.length > 150) {
    errors.client = 'Client name must be between 2 and 150 characters.';
  }

  if (!mobile) {
    errors.clientMobile = 'Mobile number is required.';
  } else if (!MOBILE_10_REGEX.test(mobile)) {
    errors.clientMobile = 'Enter a valid 10-digit mobile number.';
  }

  if (email && !isValidEmail(email)) {
    errors.clientEmail = 'Enter a valid email address.';
  }

  if (!category) {
    errors.category = 'Category is required.';
  } else if (category.length > 75) {
    errors.category = 'Category cannot exceed 75 characters.';
  }

  if (!['low', 'medium', 'high'].includes(priority)) {
    errors.priority = 'Select a valid priority.';
  }

  if (!String(status || '').trim() || !/^[a-z0-9-]+$/i.test(String(status).trim())) {
    errors.status = 'Select a valid status.';
  }

  if (!description) {
    errors.description = 'Description is required.';
  } else if (description.length > 250) {
    errors.description = 'Description cannot exceed 250 characters.';
  }

  return errors;
}

export function validateAnnouncementForm({ audience, content }) {
  const errors = {};
  const trimmed = String(content || '').trim();

  if (!['All', 'Clients', 'Employees'].includes(audience)) {
    errors.audience = 'Please select a valid audience.';
  }

  if (!trimmed) {
    errors.content = 'Announcement message is required.';
  } else if (trimmed.length < 3) {
    errors.content = 'Message must be at least 3 characters.';
  } else if (trimmed.length > 250) {
    errors.content = 'Message cannot exceed 250 characters.';
  }

  return errors;
}

export function validateTransferForm({
  transferToId,
  workLeftDescription,
  currentUserId,
}) {
  const errors = {};
  const notes = String(workLeftDescription || '').trim();

  if (!transferToId) {
    errors.transferToId = 'Please select an employee to transfer this ticket to.';
  } else if (currentUserId && String(transferToId) === String(currentUserId)) {
    errors.transferToId = 'You cannot transfer a ticket to yourself. Please select another employee.';
  }

  if (!notes) {
    errors.workLeftDescription = 'Please describe how much work is left or provide handover notes.';
  } else if (notes.length > 250) {
    errors.workLeftDescription = 'Work left description cannot exceed 250 characters.';
  }

  return errors;
}

export function validateCategoryMasterForm({ name, description, status }) {
  const errors = {};
  const trimmedName = String(name || '').trim();
  const trimmedDesc = String(description || '').trim();
  const trimmedStatus = String(status || '').trim().toLowerCase();

  if (!trimmedName) {
    errors.name = 'Category name is required.';
  } else if (trimmedName.length < 2) {
    errors.name = 'Category name must be at least 2 characters.';
  } else if (trimmedName.length > 75) {
    errors.name = 'Category name cannot exceed 75 characters.';
  } else if (!/[a-zA-Z0-9]/.test(trimmedName)) {
    errors.name = 'Category name must contain letters or numbers.';
  }

  if (trimmedStatus !== 'active' && trimmedStatus !== 'inactive') {
    errors.status = 'Please select a status.';
  }

  if (trimmedDesc.length > 255) {
    errors.description = 'Description cannot exceed 255 characters.';
  }

  return errors;
}

export function slugifyStatusKey(input = '') {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function validateStatusMasterForm({ entityType, label, color, description, status }) {
  const errors = {};
  const trimmedEntity = String(entityType || '').trim().toLowerCase();
  const trimmedLabel = String(label || '').trim();
  const trimmedColor = String(color || '').trim();
  const trimmedDesc = String(description || '').trim();
  const trimmedStatus = String(status || '').trim().toLowerCase();

  if (!['ticket', 'client', 'employee'].includes(trimmedEntity)) {
    errors.entityType = 'Please select a module (Ticket, Client, or Employee).';
  }

  if (trimmedStatus !== 'active' && trimmedStatus !== 'inactive') {
    errors.status = 'Please select a state.';
  }

  if (!trimmedLabel) {
    errors.label = 'Status name is required.';
  } else if (trimmedLabel.length < 2) {
    errors.label = 'Status name must be at least 2 characters.';
  } else if (trimmedLabel.length > 50) {
    errors.label = 'Status name cannot exceed 50 characters.';
  } else if (!/[a-zA-Z0-9]/.test(trimmedLabel)) {
    errors.label = 'Status name must contain letters or numbers.';
  }

  if (trimmedColor && !/^#[0-9a-fA-F]{6}$/.test(trimmedColor)) {
    errors.color = 'Color must be a valid hex color (e.g. #2563eb).';
  }

  if (trimmedDesc.length > 255) {
    errors.description = 'Description cannot exceed 255 characters.';
  }

  return errors;
}

export function validateDesignationMasterForm({ title, code, department, description, status }) {
  const errors = {};
  const trimmedTitle = String(title || '').trim();
  const trimmedCode = String(code || '').trim();
  const trimmedDept = String(department || '').trim();
  const trimmedDesc = String(description || '').trim();
  const trimmedStatus = String(status || '').trim().toLowerCase();

  if (!trimmedTitle) {
    errors.title = 'Designation name is required.';
  } else if (trimmedTitle.length < 2) {
    errors.title = 'Designation name must be at least 2 characters.';
  } else if (trimmedTitle.length > 100) {
    errors.title = 'Designation name cannot exceed 100 characters.';
  } else if (!/[a-zA-Z0-9]/.test(trimmedTitle)) {
    errors.title = 'Designation name must contain letters or numbers.';
  }

  if (trimmedStatus !== 'active' && trimmedStatus !== 'inactive') {
    errors.status = 'Please select a status.';
  }

  if (trimmedCode.length > 20) {
    errors.code = 'Code cannot exceed 20 characters.';
  }

  if (trimmedDept.length > 60) {
    errors.department = 'Department cannot exceed 60 characters.';
  }

  if (trimmedDesc.length > 255) {
    errors.description = 'Description cannot exceed 255 characters.';
  }

  return errors;
}

export function validateCatalogMasterForm({ name, description, status }, entityLabel = 'Item') {
  const errors = {};
  const trimmedName = String(name || '').trim();
  const trimmedDesc = String(description || '').trim();
  const trimmedStatus = String(status || '').trim().toLowerCase();

  if (!trimmedName) {
    errors.name = `${entityLabel} name is required.`;
  } else if (trimmedName.length < 2) {
    errors.name = `${entityLabel} name must be at least 2 characters.`;
  } else if (trimmedName.length > 75) {
    errors.name = `${entityLabel} name cannot exceed 75 characters.`;
  } else if (!/[a-zA-Z0-9]/.test(trimmedName)) {
    errors.name = `${entityLabel} name must contain letters or numbers.`;
  }

  if (trimmedStatus !== 'active' && trimmedStatus !== 'inactive') {
    errors.status = 'Please select a status.';
  }

  if (trimmedDesc.length > 255) {
    errors.description = 'Description cannot exceed 255 characters.';
  }

  return errors;
}

export function validateWhatsAppSettingsForm({ requestType, apiUrl, requireUrl = true }) {
  const errors = {};
  const normType = String(requestType || 'GET').trim().toUpperCase();
  const trimmedUrl = String(apiUrl || '').trim();

  if (normType !== 'GET' && normType !== 'POST') {
    errors.requestType = 'Request Type must be GET or POST.';
  }

  if (requireUrl && !trimmedUrl) {
    errors.apiUrl = 'API URL is required.';
  } else if (trimmedUrl.length > 1000) {
    errors.apiUrl = 'API URL cannot exceed 1000 characters.';
  } else if (trimmedUrl) {
    const substituted = trimmedUrl
      .replaceAll('[MOBILE_NO]', '9999999999')
      .replaceAll('[CONTENT]', 'test');
    try {
      const parsed = new URL(substituted);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.apiUrl = 'API URL must start with http:// or https://.';
      }
    } catch {
      errors.apiUrl = 'Please enter a valid http:// or https:// API URL.';
    }
  }

  return errors;
}

export function validateWhatsAppNotificationFormat({ notificationFormat }) {
  const errors = {};
  const trimmed = String(notificationFormat ?? '').trim();

  if (!trimmed) {
    errors.notificationFormat = 'Notification message is required.';
  } else if (trimmed.length < 3) {
    errors.notificationFormat = 'Notification message must be at least 3 characters.';
  } else if (trimmed.length > 165) {
    errors.notificationFormat = 'Notification message cannot exceed 165 characters.';
  }

  return errors;
}

export function validateEmailSettingsForm({
  provider,
  host,
  port,
  username,
  password,
  encryption,
  hasSavedPassword = false,
}) {
  const errors = {};
  const allowedProviders = ['SMTP'];
  const allowedEncryptions = ['SSL', 'TLS'];

  const trimmedProvider = String(provider || 'SMTP').trim();
  const trimmedHost = String(host || '').trim();
  const trimmedPort = String(port ?? '').trim();
  const trimmedUser = String(username || '').trim();
  const rawPassword = String(password ?? '');
  const trimmedEnc = String(encryption || 'SSL').trim().toUpperCase();

  if (!allowedProviders.some((p) => p.toLowerCase() === trimmedProvider.toLowerCase())) {
    errors.provider = 'Please select a valid Email Provider.';
  }

  if (!trimmedHost) {
    errors.host = 'SMTP Host is required.';
  } else if (trimmedHost.length > 255) {
    errors.host = 'SMTP Host cannot exceed 255 characters.';
  } else if (/\s/.test(trimmedHost)) {
    errors.host = 'SMTP Host cannot contain spaces.';
  }

  if (!trimmedPort) {
    errors.port = 'SMTP Port is required.';
  } else {
    const portNum = Number(trimmedPort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      errors.port = 'Port must be a number between 1 and 65535.';
    }
  }

  if (!trimmedUser) {
    errors.username = 'Email Username is required.';
  } else if (trimmedUser.length > 255) {
    errors.username = 'Username cannot exceed 255 characters.';
  }

  if (!rawPassword && !hasSavedPassword) {
    errors.password = 'Email Password is required.';
  } else if (rawPassword.length > 500) {
    errors.password = 'Password cannot exceed 500 characters.';
  }

  if (!allowedEncryptions.includes(trimmedEnc)) {
    errors.encryption = 'Encryption must be SSL or TLS.';
  }

  return errors;
}

export function validateEmailNotificationFormat({ notificationSubject, notificationFormat }) {
  const errors = validateWhatsAppNotificationFormat({ notificationFormat });
  const trimmedSubj = String(notificationSubject ?? '').trim();
  if (trimmedSubj.length > 255) {
    errors.notificationSubject = 'Subject cannot exceed 255 characters.';
  }
  return errors;
}

export function validateAdminProfileForm({ name, email, mobileNumber }) {
  const errors = {};
  const trimmedName = String(name ?? '').trim();
  const trimmedEmail = String(email ?? '').trim();
  const trimmedMobile = String(mobileNumber ?? '').trim();

  if (!trimmedName) {
    errors.name = 'Full name is required.';
  } else if (trimmedName.length < 2 || trimmedName.length > 100) {
    errors.name = 'Full name must be between 2 and 100 characters.';
  }

  if (!trimmedEmail) {
    errors.email = 'Email address is required.';
  } else if (trimmedEmail.length > 150) {
    errors.email = 'Email address cannot exceed 150 characters.';
  } else if (!EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!trimmedMobile) {
    errors.mobileNumber = 'Mobile number is required.';
  } else if (!MOBILE_10_REGEX.test(trimmedMobile)) {
    errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
  }

  return errors;
}

export function validateSecurityPinInput(securityPin) {
  const cleanPin = String(securityPin ?? '').trim();
  if (!cleanPin) {
    return 'Security PIN is required.';
  }
  if (!/^\d+$/.test(cleanPin)) {
    return 'Security PIN must contain digits only.';
  }
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return 'Security PIN must be 4 to 6 numeric digits.';
  }
  return '';
}
