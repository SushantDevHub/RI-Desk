import { API_BASE as API_ROOT_BASE } from '../../config/api.js';
import { getToken } from '../auth/authApi.js';

const BASE_URL = `${API_ROOT_BASE}/notification-settings`;

function authHeaders(withJson = false) {
  const token = getToken();
  const headers = {};
  if (withJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function handleResponse(res, fallbackMessage) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || data.message || fallbackMessage);
    err.results = data.results;
    throw err;
  }
  return data;
}

export async function getNotificationSettings() {
  const res = await fetch(BASE_URL, {
    headers: authHeaders(false),
  });
  return handleResponse(res, 'Failed to load notification settings.');
}

export async function toggleEventChannel(eventKey, channel, enabled) {
  const res = await fetch(`${BASE_URL}/${encodeURIComponent(eventKey)}/toggle`, {
    method: 'PATCH',
    headers: authHeaders(true),
    body: JSON.stringify({ channel, enabled }),
  });
  return handleResponse(res, 'Failed to toggle notification channel.');
}

export async function saveNotificationEventTemplate(eventKey, payload) {
  const res = await fetch(`${BASE_URL}/${encodeURIComponent(eventKey)}`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'Failed to save notification template.');
}

export async function sendTestNotification(payload) {
  const res = await fetch(`${BASE_URL}/test`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload),
  });
  return handleResponse(res, 'Failed to send test notification.');
}

export async function getNotificationHistory({
  eventKey = '',
  channel = '',
  status = '',
  limit = 100,
} = {}) {
  const params = new URLSearchParams();
  if (eventKey) params.set('eventKey', eventKey);
  if (channel) params.set('channel', channel);
  if (status) params.set('status', status);
  if (limit) params.set('limit', String(limit));

  const query = params.toString();
  const res = await fetch(`${BASE_URL}/history${query ? `?${query}` : ''}`, {
    headers: authHeaders(false),
  });
  return handleResponse(res, 'Failed to load notification history.');
}
