/**
 * API integration for raising and publicly tracking tickets.
 */

import { API_BASE } from '../../config/api.js';

const RAISE_URL = `${API_BASE}/tickets/raise`;
const TRACK_URL = `${API_BASE}/tickets/track`;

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
 * @returns {Promise<{ success: boolean, message: string, ticketId: string, ticket: object, secretCode: string, trackingPath: string, trackingUrl: string, trackingExpiresAt: string }>}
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

/**
 * Fetches ticket details and comments via a 48-character secret code (no login required).
 */
export async function fetchTrackedTicket(secretCode) {
  const clean = String(secretCode || '').trim();
  const response = await fetch(`${TRACK_URL}/${encodeURIComponent(clean)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  });

  const data = await parseJsonSafe(response);
  if (!response.ok) {
    const err = new Error(data.error || 'Unable to load ticket details.');
    err.code = data.code || '';
    err.status = response.status;
    throw err;
  }
  return data;
}

/**
 * Adds a client comment using a 48-character secret code (no login required).
 */
export async function postTrackedTicketComment(secretCode, { comment, authorName = '' }) {
  const clean = String(secretCode || '').trim();
  const response = await fetch(`${TRACK_URL}/${encodeURIComponent(clean)}/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ comment, authorName }),
  });

  const data = await parseJsonSafe(response);
  if (!response.ok) {
    const err = new Error(data.error || 'Failed to add comment.');
    err.code = data.code || '';
    err.status = response.status;
    throw err;
  }
  return data;
}
