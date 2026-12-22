/**
 * Central API base configuration for RI-Desk frontend.
 * Uses Vite env var `VITE_API_BASE_URL` (set in `frontend/.env` or `frontend/.env.production`)
 * and falls back to `http://localhost:4000` during local development.
 */
const rawApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim();

export const API_ROOT = (rawApiBaseUrl || 'http://localhost:4000')
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '');

export const API_BASE = `${API_ROOT}/api`;