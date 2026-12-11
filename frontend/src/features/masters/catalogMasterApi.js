import { getToken } from '../auth/authApi.js';
import { API_BASE as API_ROOT_BASE } from '../../config/api.js';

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
 * Builds a CRUD API client for Services Master and Features Master.
 */
export function createCatalogMasterApi({ resource, listKey, itemKey }) {
  const baseUrl = `${API_ROOT_BASE}/${resource}`;

  return {
    async getActive() {
      const data = await req(baseUrl);
      return Array.isArray(data[listKey]) ? data[listKey] : [];
    },

    async getAdmin() {
      const data = await req(`${baseUrl}/admin`);
      return Array.isArray(data[listKey]) ? data[listKey] : [];
    },

    async create(payload) {
      const data = await req(baseUrl, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return data[itemKey];
    },

    async update(id, updates) {
      const data = await req(`${baseUrl}/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      return data[itemKey];
    },

    async toggleStatus(id, status) {
      const data = await req(`${baseUrl}/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(status ? { status } : {}),
      });
      return data[itemKey];
    },

    async remove(id) {
      return req(`${baseUrl}/${id}`, {
        method: 'DELETE',
      });
    },
  };
}

export const servicesMasterApi = createCatalogMasterApi({
  resource: 'services',
  listKey: 'services',
  itemKey: 'service',
});

export const featuresMasterApi = createCatalogMasterApi({
  resource: 'features',
  listKey: 'features',
  itemKey: 'feature',
});
