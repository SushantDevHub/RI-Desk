import { getToken } from '../auth/authApi.js';
import { API_BASE as API_ROOT_BASE } from '../../config/api.js';

const API_BASE = `${API_ROOT_BASE}/designations`;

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
 * Fetches active designations for Employee Create / Edit forms.
 */
export async function getActiveDesignations() {
  const data = await req(API_BASE);
  return Array.isArray(data.designations) ? data.designations : [];
}

/**
 * Fetches all designations (active & inactive) for Admin Masters management.
 */
export async function getAdminDesignations() {
  const data = await req(`${API_BASE}/admin`);
  return Array.isArray(data.designations) ? data.designations : [];
}

/**
 * Creates a new designation master entry.
 */
export async function createDesignation(payload) {
  const data = await req(API_BASE, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.designation;
}

/**
 * Updates an existing designation master entry.
 */
export async function updateDesignation(id, updates) {
  const data = await req(`${API_BASE}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  return data.designation;
}

/**
 * Toggles or sets designation active status ('active' | 'inactive').
 */
export async function toggleDesignationStatus(id, status) {
  const data = await req(`${API_BASE}/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(status ? { status } : {}),
  });
  return data.designation;
}

/**
 * Deletes a designation master entry.
 */
export async function deleteDesignation(id) {
  return req(`${API_BASE}/${id}`, {
    method: 'DELETE',
  });
}
