/**
 * Resolves allowlisted CORS/public frontend origins and validates Origin headers
 * without trusting arbitrary unverified request headers.
 */

const DEFAULT_ALLOWED_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

export function normalizeOriginUrl(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw || raw === '*') return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function getAllowedOriginList(rawEnv = process.env.ALLOWED_ORIGINS) {
  const source =
    typeof rawEnv === 'string' && rawEnv.trim() ? rawEnv : DEFAULT_ALLOWED_ORIGINS;
  const list = [];
  for (const entry of source.split(',')) {
    const normalized = normalizeOriginUrl(entry);
    if (normalized && !list.includes(normalized)) {
      list.push(normalized);
    }
  }
  return list;
}

export function isOriginAllowed(origin, allowedOrigins = getAllowedOriginList()) {
  if (!origin) return true;
  const normalized = normalizeOriginUrl(origin);
  if (!normalized) return false;
  return allowedOrigins.some(
    (allowed) => allowed.toLowerCase() === normalized.toLowerCase()
  );
}

export function resolvePublicAppUrl(req) {
  const configured = normalizeOriginUrl(process.env.PUBLIC_APP_URL);
  if (configured) {
    return configured;
  }

  const allowedOrigins = getAllowedOriginList();
  const originHeader = normalizeOriginUrl(req?.headers?.origin);
  if (originHeader && isOriginAllowed(originHeader, allowedOrigins)) {
    return originHeader;
  }

  return allowedOrigins[0] || 'http://localhost:5173';
}
