import cors from 'cors';
import { getAllowedOriginList, isOriginAllowed } from './publicAppUrl.js';

const REQUIRED_ORIGINS = [
  'https://ri-desk-beta.vercel.app',
  'https://ri-desk-rvce.vercel.app',
  'https://ri-desk-wz5s.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export function createCorsPolicy(configuredOrigins = process.env.ALLOWED_ORIGINS) {
  const configured = typeof configuredOrigins === 'string' ? configuredOrigins : '';
  const allowedOrigins = getAllowedOriginList([...REQUIRED_ORIGINS, configured].join(','));

  const middleware = cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin, allowedOrigins)) {
        return callback(null, true);
      }
      const corsErr = new Error('Origin not allowed by CORS');
      corsErr.status = 403;
      return callback(corsErr);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  return { allowedOrigins, middleware };
}
