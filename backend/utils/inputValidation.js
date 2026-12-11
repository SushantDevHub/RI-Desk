/**
 * Shared backend input validation & sanitization helpers.
 * Ensures strict primitive types (prevents object/array coercion) and bounded inputs.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Checks that a value is strictly a string and trims it; returns null if not a string.
 */
export function asStrictString(value) {
  return typeof value === 'string' ? value.trim() : null;
}

/**
 * Parses a positive integer ID strictly from string or number (rejects floats, <=0, trailing chars).
 */
export function parsePositiveInt(value, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= min && value <= max ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d{1,18}$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
  }
  return null;
}

/**
 * Validates alphanumeric/underscore/hyphen string IDs (e.g. TKT-1001, CLI-1001, ndh_...).
 */
export function isSafeStringId(value, maxLength = 64) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= maxLength && SAFE_ID_REGEX.test(trimmed);
}

/**
 * Sanitizes string arrays with strict item count & per-item length caps.
 */
export function cleanBoundedStringArray(list, { maxItems = 100, maxItemLength = 100 } = {}) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== 'string' && typeof item !== 'number') continue;
    const clean = String(item).trim().slice(0, maxItemLength);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}
