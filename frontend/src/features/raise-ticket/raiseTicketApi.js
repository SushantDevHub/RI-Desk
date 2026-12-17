/**
 * API integration for public ticket submission.
 */

import { API_BASE } from '../../config/api.js';

const RAISE_URL = `${API_BASE}/tickets/raise`;

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    throw new Error(`Server returned an invalid response (${response.status}).`);
  }
}

/**
 * Submits a newly raised ticket to the backend.
 *
 * @param {object} ticketData
 * @returns {Promise<{ success: boolean, message: string, ticketId: string, ticket: object, deliveryStatus: object }>}
 */
export async function submitRaiseTicket(ticketData) {
  const response = await fetch(RAISE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(ticketData),
  });

  const data = await parseJsonSafe(response);

  if (!response.ok) {
    if (data.errors && typeof data.errors === 'object') {
      const errorMsg = Object.values(data.errors).join(' ');
      const err = new Error(errorMsg || data.error || 'Validation failed.');
      err.fieldErrors = data.errors;
      throw err;
    }
    throw new Error(data.error || 'Failed to submit ticket. Please try again.');
  }

  return data;
}
