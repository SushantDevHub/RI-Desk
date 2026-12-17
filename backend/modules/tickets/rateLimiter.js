/**
 * In-memory sliding-window rate limiter factory and public ticket limiter.
 * Uses req.ip (respecting Express trust proxy config safely) rather than spoofable raw headers.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_IPS = 10000;
const allMaps = [];

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const { map, windowMs } of allMaps) {
    for (const [ip, timestamps] of map.entries()) {
      const valid = timestamps.filter((time) => now - time < windowMs);
      if (valid.length === 0) {
        map.delete(ip);
      } else {
        map.set(ip, valid);
      }
    }
  }
}, 5 * 60 * 1000);

if (cleanupInterval && typeof cleanupInterval.unref === 'function') {
  cleanupInterval.unref();
}

export function createRateLimiter({
  windowMs = WINDOW_MS,
  maxRequests = 10,
  errorMessage = 'Too many requests from this network. Please wait and try again.',
} = {}) {
  const requestsByIp = new Map();
  allMaps.push({ map: requestsByIp, windowMs });

  return function rateLimitMiddleware(req, res, next) {
    const clientIp = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const now = Date.now();

    if (requestsByIp.size >= MAX_TRACKED_IPS && !requestsByIp.has(clientIp)) {
      const firstKey = requestsByIp.keys().next().value;
      if (firstKey !== undefined) requestsByIp.delete(firstKey);
    }

    let timestamps = requestsByIp.get(clientIp) || [];
    timestamps = timestamps.filter((time) => now - time < windowMs);

    if (timestamps.length >= maxRequests) {
      const earliest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - earliest)) / 1000));
      const retryAfterMinutes = Math.ceil(retryAfterSec / 60);

      res.set('Retry-After', String(retryAfterSec));
      res.set('X-RateLimit-Limit', String(maxRequests));
      res.set('X-RateLimit-Remaining', '0');
      res.set('X-RateLimit-Reset', String(Math.ceil((earliest + windowMs) / 1000)));

      return res.status(429).json({
        success: false,
        error:
          typeof errorMessage === 'function'
            ? errorMessage(retryAfterMinutes, retryAfterSec)
            : errorMessage,
        retryAfterSeconds: retryAfterSec,
      });
    }

    timestamps.push(now);
    requestsByIp.set(clientIp, timestamps);

    res.set('X-RateLimit-Limit', String(maxRequests));
    res.set('X-RateLimit-Remaining', String(Math.max(0, maxRequests - timestamps.length)));
    res.set('X-RateLimit-Reset', String(Math.ceil((timestamps[0] + windowMs) / 1000)));

    next();
  };
}

export const raiseTicketRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  errorMessage: (mins) =>
    `Too many tickets submitted from this network. Please wait ${mins} minute(s) before submitting another ticket.`,
});

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  errorMessage: (mins) =>
    `Too many authentication attempts. Please wait ${mins} minute(s) before trying again.`,
});

export const supportOtpRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  errorMessage: (mins) =>
    `Too many OTP verification requests from this network. Please wait ${mins} minute(s) before trying again.`,
});

export const supportCommentLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  errorMessage: (mins) =>
    `Too many comments posted from this network. Please wait ${mins} minute(s) before trying again.`,
});

export function resetRateLimits() {
  for (const { map } of allMaps) {
    map.clear();
  }
}
