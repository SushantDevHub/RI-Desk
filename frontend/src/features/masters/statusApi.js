import { getToken } from '../auth/authApi.js';
import { API_BASE as API_ROOT_BASE } from '../../config/api.js';

const API_BASE = `${API_ROOT_BASE}/statuses`;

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
 * Fetches active status master entries (optionally filtered by entityType).
 */
export async function getActiveStatuses(entityType = '') {
  const query = entityType ? `?entityType=${encodeURIComponent(entityType)}` : '';
  const data = await req(`${API_BASE}${query}`);
  return Array.isArray(data.statuses) ? data.statuses : [];
}

/**
 * Fetches all statuses (active & inactive) for Admin Masters management.
 */
export async function getAdminStatuses(entityType = '') {
  const query = entityType ? `?entityType=${encodeURIComponent(entityType)}` : '';
  const data = await req(`${API_BASE}/admin${query}`);
  return Array.isArray(data.statuses) ? data.statuses : [];
}

/**
 * Creates a new status master entry.
 */
export async function createStatus(payload) {
  const data = await req(API_BASE, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.statusItem;
}

/**
 * Updates an existing status master entry.
 */
export async function updateStatus(id, updates) {
  const data = await req(`${API_BASE}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  return data.statusItem;
}

/**
 * Toggles or sets a status master item's active state ('active' | 'inactive').
 */
export async function toggleStatusState(id, status) {
  const data = await req(`${API_BASE}/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(status ? { status } : {}),
  });
  return data.statusItem;
}

/**
 * Deletes a non-system status master entry.
 */
export async function deleteStatus(id) {
  return req(`${API_BASE}/${id}`, {
    method: 'DELETE',
  });
}
