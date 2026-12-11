import { getToken } from '../auth/authApi.js';
import { API_BASE as API_ROOT_BASE } from '../../config/api.js';

const API_BASE = `${API_ROOT_BASE}/extras`;

async function req(url, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(
      data.error || data.message || `Request failed with status ${res.status}`
    );
    if (data.errors && typeof data.errors === 'object') {
      err.fieldErrors = data.errors;
    }
    throw err;
  }

  return data;
}

/**
 * Fetches Personal WhatsApp Settings for Admin Extras view.
 */
export async function getWhatsAppSettings() {
  const data = await req(`${API_BASE}/whatsapp`);
  return (
    data.settings || {
      id: 1,
      enabled: false,
      requestType: 'GET',
      apiUrl: '',
      notificationFormat: '',
    }
  );
}

/**
 * Saves Personal WhatsApp Settings (toggle, requestType, apiUrl).
 */
export async function saveWhatsAppSettings(payload = {}) {
  return req(`${API_BASE}/whatsapp`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/**
 * Fetches the saved WhatsApp Notification Format message.
 */
export async function getWhatsAppNotificationFormat() {
  const data = await req(`${API_BASE}/whatsapp/format`);
  return (
    data.format || {
      notificationFormat: data.settings?.notificationFormat || '',
      updatedBy: data.settings?.updatedBy || '',
      updatedAt: data.settings?.updatedAt || '',
    }
  );
}

/**
 * Saves the WhatsApp Notification Format message.
 */
export async function saveWhatsAppNotificationFormat({ notificationFormat }) {
  return req(`${API_BASE}/whatsapp/format`, {
    method: 'PUT',
    body: JSON.stringify({ notificationFormat }),
  });
}

/**
 * Fetches Email Settings for Admin Extras view.
 */
export async function getEmailSettings() {
  const data = await req(`${API_BASE}/email`);
  return (
    data.settings || {
      id: 1,
      enabled: false,
      provider: 'SMTP',
      host: '',
      port: '',
      username: '',
      hasPassword: false,
      encryption: 'SSL',
      notificationSubject: '',
      notificationFormat: '',
    }
  );
}

/**
 * Saves Email Settings (toggle, SMTP credentials, encryption).
 */
export async function saveEmailSettings(payload = {}) {
  return req(`${API_BASE}/email`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

/**
 * Saves the Email Notification Format subject & message.
 */
export async function saveEmailNotificationFormat({ notificationSubject, notificationFormat }) {
  return req(`${API_BASE}/email/format`, {
    method: 'PUT',
    body: JSON.stringify({ notificationSubject, notificationFormat }),
  });
}

export async function testEmailSettings({ to, subject, message }) {
  return req(`${API_BASE}/email/test`, {
    method: 'POST',
    body: JSON.stringify({ to, subject, message }),
  });
}

export async function testWhatsAppSettings({ to, message }) {
  return req(`${API_BASE}/whatsapp/test`, {
    method: 'POST',
    body: JSON.stringify({ to, message }),
  });
}
