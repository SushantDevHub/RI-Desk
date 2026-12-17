import { API_BASE } from '../../config/api.js';

const CLIENT_TOKEN_KEY = 'ri_support_client_token';
const CLIENT_PROFILE_KEY = 'ri_support_client_profile';
const CLIENT_EXPIRY_KEY = 'ri_support_client_expires_at';
export const CLIENT_SUPPORT_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

export class SupportAuthError extends Error {
  constructor(message = 'Your verification session expired. Please verify again.') {
    super(message);
    this.name = 'SupportAuthError';
    this.code = 'CLIENT_AUTH_EXPIRED';
    this.status = 401;
  }
}

function parseJwtExpiryMs(token) {
  if (!token || typeof token !== 'string') return 0;
  const parts = token.split('.');
  if (parts.length !== 3) return 0;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    const expSec = Number(payload?.exp);
    return Number.isFinite(expSec) && expSec > 0 ? expSec * 1000 : 0;
  } catch {
    return 0;
  }
}

export function clearClientSupportSession() {
  try {
    localStorage.removeItem(CLIENT_TOKEN_KEY);
    localStorage.removeItem(CLIENT_PROFILE_KEY);
    localStorage.removeItem(CLIENT_EXPIRY_KEY);
  } catch {
    // Ignore storage clear errors
  }
  try {
    sessionStorage.removeItem(CLIENT_TOKEN_KEY);
    sessionStorage.removeItem(CLIENT_PROFILE_KEY);
  } catch {
    // Ignore legacy storage cleanup errors
  }
}

export function getClientSupportSessionExpiry() {
  try {
    const token = localStorage.getItem(CLIENT_TOKEN_KEY) || '';
    if (!token) return 0;
    const jwtExpMs = parseJwtExpiryMs(token);
    const storedExpMs = Number(localStorage.getItem(CLIENT_EXPIRY_KEY) || 0);
    if (jwtExpMs > 0 && storedExpMs > 0) {
      return Math.min(jwtExpMs, storedExpMs);
    }
    return jwtExpMs || storedExpMs || 0;
  } catch {
    return 0;
  }
}

export function getClientSupportToken() {
  try {
    const token = localStorage.getItem(CLIENT_TOKEN_KEY) || '';
    if (!token) return '';
    const expiresAtMs = getClientSupportSessionExpiry();
    if (!expiresAtMs || Date.now() >= expiresAtMs) {
      clearClientSupportSession();
      return '';
    }
    return token;
  } catch {
    return '';
  }
}

export function getStoredClientProfile() {
  try {
    if (!getClientSupportToken()) return null;
    const raw = localStorage.getItem(CLIENT_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setClientSupportSession(token, client, expiresAt = null) {
  try {
    if (token) {
      localStorage.setItem(CLIENT_TOKEN_KEY, token);
      const jwtExpMs = parseJwtExpiryMs(token);
      const parsedExplicitMs = expiresAt ? Date.parse(expiresAt) : NaN;
      const effectiveExpMs =
        jwtExpMs > 0
          ? jwtExpMs
          : Number.isFinite(parsedExplicitMs) && parsedExplicitMs > 0
          ? parsedExplicitMs
          : Date.now() + CLIENT_SUPPORT_SESSION_TTL_MS;
      localStorage.setItem(CLIENT_EXPIRY_KEY, String(effectiveExpMs));
    }
    if (client) {
      localStorage.setItem(CLIENT_PROFILE_KEY, JSON.stringify(client));
    }
  } catch {
    // Ignore storage write errors in restricted privacy modes
  }
}

async function parseJsonSafe(res) {
  return res.json().catch(() => ({}));
}

async function authFetch(path, options = {}) {
  const token = getClientSupportToken();
  if (!token) {
    throw new SupportAuthError('Your 1-hour session expired. Please verify with OTP again.');
  }

  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${token}`,
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await parseJsonSafe(res);

  if (res.status === 401) {
    clearClientSupportSession();
    throw new SupportAuthError(data.error || 'Session expired. Please verify with OTP again.');
  }

  if (!res.ok) {
    const err = new Error(data.error || data.message || 'Request failed.');
    err.status = res.status;
    throw err;
  }

  return data;
}

export async function requestClientSupportOtp({ clientCode, mobileNumber }) {
  const res = await fetch(`${API_BASE}/support/auth/request-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientCode: String(clientCode || '').trim(),
      mobileNumber: String(mobileNumber || '').trim(),
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || data.message || 'Unable to send OTP.');
  }
  return data;
}

export async function verifyClientSupportOtp({ clientCode, mobileNumber, otp }) {
  const res = await fetch(`${API_BASE}/support/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientCode: String(clientCode || '').trim(),
      mobileNumber: String(mobileNumber || '').trim(),
      otp: String(otp || '').trim(),
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data.error || data.message || 'OTP verification failed.');
  }
  setClientSupportSession(data.token, data.client, data.expiresAt);
  return data;
}

export async function fetchClientSupportProfile() {
  const data = await authFetch('/support/me');
  if (data.client) {
    setClientSupportSession(null, data.client);
  }
  return data;
}

export async function fetchClientSupportTickets() {
  const data = await authFetch('/support/tickets');
  if (data.client) {
    setClientSupportSession(null, data.client);
  }
  return data;
}

export async function fetchClientSupportTicketDetail(ticketId) {
  return authFetch(`/support/tickets/${encodeURIComponent(ticketId)}`);
}

export async function postClientSupportComment(ticketId, comment) {
  return authFetch(`/support/tickets/${encodeURIComponent(ticketId)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  });
}
