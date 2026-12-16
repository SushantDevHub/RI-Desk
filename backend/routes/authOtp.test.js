import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import '../config/env.js';
import authRouter, { parseOtpIdentifier } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HISTORY_FILE = path.join(__dirname, '..', 'data', 'notification_delivery_history.json');

let server = null;
let baseUrl = '';
let historySnapshot = null;

before(async () => {
  historySnapshot = fs.existsSync(HISTORY_FILE)
    ? fs.readFileSync(HISTORY_FILE, 'utf-8')
    : null;
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'ri_desk_test_secret_auth_otp';
  }
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  // Allow background fire-and-forget dispatch promises to settle before restoring snapshot
  await new Promise((resolve) => setTimeout(resolve, 150));
  if (historySnapshot !== null) {
    fs.writeFileSync(HISTORY_FILE, historySnapshot, 'utf-8');
  }
});

test('parseOtpIdentifier accepts both 10-digit mobile numbers and email addresses', () => {
  assert.deepEqual(parseOtpIdentifier({ identifier: ' 9876543210 ' }), {
    kind: 'mobile',
    value: '9876543210',
    storeKey: 'mobile:9876543210',
  });
  assert.deepEqual(parseOtpIdentifier({ mobileNumber: '9876543210' }), {
    kind: 'mobile',
    value: '9876543210',
    storeKey: 'mobile:9876543210',
  });
  assert.deepEqual(parseOtpIdentifier({ identifier: ' User@Example.COM ' }), {
    kind: 'email',
    value: 'user@example.com',
    storeKey: 'email:user@example.com',
  });
  assert.deepEqual(parseOtpIdentifier({ email: 'admin@ridesk.com' }), {
    kind: 'email',
    value: 'admin@ridesk.com',
    storeKey: 'email:admin@ridesk.com',
  });
  assert.equal(parseOtpIdentifier({ identifier: '12345' }), null);
  assert.equal(parseOtpIdentifier({ identifier: 'bad-email@' }), null);
});

test('request-login-otp and verify-login-otp handle mobile or email input with concise confirmation', async () => {
  const invalidRes = await fetch(`${baseUrl}/api/auth/request-login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'not-valid' }),
  });
  assert.equal(invalidRes.status, 400);

  const mobileRes = await fetch(`${baseUrl}/api/auth/request-login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '9876543210' }),
  });
  const mobileData = await mobileRes.json();
  assert.equal(mobileRes.status, 200);
  assert.equal(mobileData.message, 'OTP sent to your registered mobile number or email.');

  const emailRes = await fetch(`${baseUrl}/api/auth/request-login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'webdevop005@gmail.com' }),
  });
  const emailData = await emailRes.json();
  assert.equal(emailRes.status, 200);
  assert.equal(emailData.message, 'OTP sent to your registered mobile number or email.');

  const badVerifyRes = await fetch(`${baseUrl}/api/auth/verify-login-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'webdevop005@gmail.com', otp: '000000' }),
  });
  assert.equal(badVerifyRes.status, 401);
});
