import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createCorsPolicy } from '../utils/corsPolicy.js';

test('allows explicit RI-Desk origins and handles credential-free CORS preflights', async () => {
  const { allowedOrigins, middleware } = createCorsPolicy('https://ops.example.com');
  const app = express();
  app.use(middleware);
  app.post('/api/auth/login', (_req, res) => res.status(400).end());
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).end();
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const endpoint = `http://127.0.0.1:${address.port}/api/auth/login`;

  try {
    const allowed = [
      'https://ri-desk-beta.vercel.app',
      'https://ri-desk-rvce.vercel.app',
      'https://ri-desk-wz5s.vercel.app',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'https://ops.example.com',
    ];

    for (const origin of allowed) {
      assert.ok(allowedOrigins.includes(origin), `${origin} is in the allowlist`);
      const response = await fetch(endpoint, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization',
        },
      });

      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(
        response.headers.get('access-control-allow-methods'),
        'GET,POST,PUT,PATCH,DELETE,OPTIONS'
      );
      assert.equal(
        response.headers.get('access-control-allow-headers'),
        'Content-Type,Authorization'
      );
      assert.equal(response.headers.get('access-control-allow-credentials'), null);
    }

    const rejected = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://untrusted.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
