import { getToken } from '../auth/authApi.js';
import { API_BASE as API_ROOT_BASE } from '../../config/api.js';

const API_BASE = `${API_ROOT_BASE}/categories`;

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
 * Fetches active ticket categories (publicly accessible for Raise Ticket & dropdowns).
 */
export async function getActiveCategories() {
  const data = await req(API_BASE);
  if (!Array.isArray(data.categories)) {
    throw new Error('The categories API returned an invalid response.');
  }
  return data.categories;
}

/**
 * Fetches all categories (active & inactive) for Admin Masters management.
 */
export async function getAdminCategories() {
  const data = await req(`${API_BASE}/admin`);
  return Array.isArray(data.categories) ? data.categories : [];
}

/**
 * Creates a new category master entry.
 */
export async function createCategory(payload) {
  const data = await req(API_BASE, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.category;
}

/**
 * Updates an existing category master entry.
 */
export async function updateCategory(id, updates) {
  const data = await req(`${API_BASE}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  return data.category;
}

/**
 * Toggles or sets category status ('active' | 'inactive').
 */
export async function toggleCategoryStatus(id, status) {
  const data = await req(`${API_BASE}/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(status ? { status } : {}),
  });
  return data.category;
}

/**
 * Deletes a category master entry.
 */
export async function deleteCategory(id) {
  return req(`${API_BASE}/${id}`, {
    method: 'DELETE',
  });
}
