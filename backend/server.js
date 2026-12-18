import './config/env.js';
import http from 'http';
import express from 'express';
import {
  connectDB,
  isDatabaseConnected,
  getDbConfigInfo,
  closeDB,
} from './config/db.js';
import authRoutes from './routes/auth.js';
import ticketsRoutes from './routes/tickets.js';
import employeeAnalyticsRoutes from './routes/employeeAnalytics.js';
import myPerformanceRoutes from './routes/myPerformance.js';
import clientAnalyticsRoutes from './routes/clientAnalytics.js';
import usersRoutes from './routes/users.js';
import designationsRoutes from './routes/designations.js';
import clientsRoutes from './routes/clients.js';
import announcementsRoutes from './routes/announcements.js';
import notificationsRoutes from './routes/notifications.js';
import categoriesRoutes from './routes/categories.js';
import statusesRoutes from './routes/statuses.js';
import servicesRoutes from './routes/services.js';
import featuresRoutes from './routes/features.js';
import extrasRoutes from './routes/extras.js';
import notificationSettingsRoutes from './routes/notificationSettings.js';
import raiseTicketRoutes from './modules/tickets/ticketRoutes.js';
import supportRoutes from './modules/support/supportRoutes.js';
import {
  isOriginAllowed,
  normalizeOriginUrl,
} from './utils/publicAppUrl.js';
import { createCorsPolicy } from './utils/corsPolicy.js';
import {
  initSocketServer,
  closeSocketServer,
} from './utils/socketServer.js';
import {
  startInactivityScheduler,
  stopInactivityScheduler,
} from './modules/tickets/inactivityMonitorService.js';

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 4000;

// Respect X-Forwarded-For behind reverse proxies (Nginx, Cloudflare, Render, etc.)
app.set('trust proxy', 1);

// HTTP Security Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

const rawCorsConfig = String(process.env.ALLOWED_ORIGINS || '');
if (rawCorsConfig.includes('*')) {
  console.warn(
    '\x1b[33m[Security Warning]\x1b[0m Wildcard "*" in ALLOWED_ORIGINS is ignored. Specify explicit origins.'
  );
}
const { allowedOrigins, middleware: corsMiddleware } = createCorsPolicy(rawCorsConfig);

app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    console.warn(
      `[CORS] Rejected ${req.method} ${req.path} from ${normalizeOriginUrl(origin) || 'invalid origin'}`
    );
  }
  next();
});

app.use(corsMiddleware);

// Scoped JSON payload limits (8mb for ticket screenshots, 5mb for bulk imports, 256kb default)
const largeTicketJson = express.json({ limit: '8mb' });
const mediumBulkJson = express.json({ limit: '5mb' });
const defaultJson = express.json({ limit: '256kb' });

app.use('/api/tickets', largeTicketJson);
app.use('/api/clients/bulk', mediumBulkJson);
app.use(defaultJson);

app.use('/api/tickets', raiseTicketRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/employee-analytics', employeeAnalyticsRoutes);
app.use('/api/my-performance', myPerformanceRoutes);
app.use('/api/client-analytics', clientAnalyticsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/designations', designationsRoutes);
app.use('/api/clients', clientsRoutes);
app.use('/api/announcements', announcementsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/statuses', statusesRoutes);
app.use('/api/services', servicesRoutes);
app.use('/api/features', featuresRoutes);
app.use('/api/extras', extrasRoutes);
app.use('/api/notification-settings', notificationSettingsRoutes);

// Health check endpoint with database status (without leaking internal host/IP)
app.get('/api/health', (req, res) => {
  const isDbConnected = isDatabaseConnected();
  const dbInfo = getDbConfigInfo();
    return res.json({
      status: 'ok',
      database: isDbConnected ? 'connected' : 'disconnected',
      databaseName: isDbConnected ? dbInfo.database : null,
      storageMode: isDbConnected ? 'mysql' : 'json-fallback',
      supportCenterEnabled: true,
      timestamp: new Date().toISOString(),
    });
});

// Root status endpoint
app.get('/', (req, res) => {
  res.send('RI-Desk Backend is running!');
});

// Unknown API routes -> JSON 404
app.use('/api', (req, res) => {
  console.warn(`[API 404] ${req.method} ${req.path}`);
  return res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized Express error handler (prevents stack trace/HTML leaks)
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err?.status === 403) {
    return res.status(403).json({ error: err.message || 'Forbidden.' });
  }
  console.error('Unhandled API error:', err);
  return res.status(err?.status || 500).json({
    error: 'Internal server error.',
  });
});

async function startServer() {
  try {
    if (process.env.NODE_ENV === 'production') {
      const jwtSecret = String(process.env.JWT_SECRET || '').trim();
      if (!jwtSecret || jwtSecret.includes('replace_with') || jwtSecret.length < 16) {
        throw new Error(
          'Production startup aborted: JWT_SECRET must be at least 16 non-placeholder characters.'
        );
      }
      if (!String(process.env.ALLOWED_ORIGINS || '').trim()) {
        console.warn(
          '\x1b[33m[Deployment Warning]\x1b[0m ALLOWED_ORIGINS is unset in production; defaulting to localhost origins.'
        );
      }
      if (!String(process.env.PUBLIC_APP_URL || '').trim()) {
        console.warn(
          '\x1b[33m[Deployment Warning]\x1b[0m PUBLIC_APP_URL is unset in production; email tracking links will use fallback origin.'
        );
      }
    }

    console.log('[Startup] Initializing MySQL database connection...');
    await connectDB({ autoReconnect: true });
    const isDbConnected = isDatabaseConnected();
    console.log(
      `[Startup] Database initialized (${isDbConnected ? 'MySQL (ri_desk)' : 'Local JSON Fallback Mode'}).`
    );

    const httpServer = http.createServer(app);
    initSocketServer(httpServer, { allowedOrigins });

    const server = httpServer.listen(PORT, () => {
      console.log(`Auth API (JWT + Socket.IO) listening on http://localhost:${PORT}`);
    });

    startInactivityScheduler();

    const shutdown = async (signal) => {
      console.log(`${signal} signal received. Stopping scheduler, Socket.IO, HTTP server and MySQL pool...`);
      stopInactivityScheduler();
      await closeSocketServer();
      server.close(async () => {
        await closeDB();
        console.log('Server closed.');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    return server;
  } catch (error) {
    console.error(`\x1b[31m[Startup Fatal Error]\x1b[0m Failed during server startup.`);
    console.error(`Reason: ${error.message}`);
    process.exit(1);
  }
}

startServer();

export default app;
