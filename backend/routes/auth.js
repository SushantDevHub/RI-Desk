import crypto from 'crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import {
  findUserByMobile,
  findUserByEmail,
  findUserById,
  getAllUsers,
  updateUser,
} from '../utils/userStore.js';
import { isDatabaseConnected } from '../config/db.js';
import { createChannelNotification } from '../utils/notificationStore.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';
import { createRateLimiter } from '../modules/tickets/rateLimiter.js';
import { EMAIL_REGEX } from '../utils/inputValidation.js';

const router = express.Router();

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_OTP_STORE_ENTRIES = 10000;
const loginOtpStore = new Map();

function pruneExpiredOtpEntries(now = Date.now()) {
  for (const [key, entry] of loginOtpStore.entries()) {
    if (!entry || entry.expiresAt <= now) {
      loginOtpStore.delete(key);
    }
  }
  while (loginOtpStore.size >= MAX_OTP_STORE_ENTRIES) {
    const oldestKey = loginOtpStore.keys().next().value;
    if (oldestKey === undefined) break;
    loginOtpStore.delete(oldestKey);
  }
}

function hashOtpCode(identifierKey, otp) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    throw new Error('Server authentication secret is not configured.');
  }
  return crypto
    .createHmac('sha256', secret)
    .update(`${identifierKey}:${otp}`)
    .digest('hex');
}

export function parseOtpIdentifier(body = {}) {
  const { identifier, mobileNumber, email } = body || {};
  const raw =
    typeof identifier === 'string'
      ? identifier
      : typeof mobileNumber === 'string'
      ? mobileNumber
      : typeof email === 'string'
      ? email
      : '';
  const trimmed = raw.trim();
  if (/^\d{10}$/.test(trimmed)) {
    return { kind: 'mobile', value: trimmed, storeKey: `mobile:${trimmed}` };
  }
  if (trimmed.length > 0 && trimmed.length <= 150 && EMAIL_REGEX.test(trimmed)) {
    const normalized = trimmed.toLowerCase();
    return { kind: 'email', value: normalized, storeKey: `email:${normalized}` };
  }
  return null;
}

async function findUserByOtpIdentifier(parsed) {
  if (!parsed) return null;
  if (parsed.kind === 'mobile') {
    return await findUserByMobile(parsed.value);
  }
  return await findUserByEmail(parsed.value);
}

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  errorMessage: (mins) =>
    `Too many login attempts from this network. Please wait ${mins} minute(s) before trying again.`,
});

const forgotRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  errorMessage: (mins) =>
    `Too many password reset requests. Please wait ${mins} minute(s) before trying again.`,
});

const sensitiveAccountRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  errorMessage: (mins) =>
    `Too many security verification attempts. Please wait ${mins} minute(s) before trying again.`,
});

// ==============================
// LOGIN
// ==============================

router.post('/login', loginRateLimiter, async (req, res) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server authentication configuration error.' });
    }

    const { mobileNumber, password, remember = true } = req.body || {};

    if (
      typeof mobileNumber !== 'string' ||
      !mobileNumber.trim() ||
      typeof password !== 'string' ||
      !password
    ) {
      return res.status(400).json({
        error: 'Mobile number and password are required.',
      });
    }

    const cleanMobile = mobileNumber.trim();
    if (!/^\d{10}$/.test(cleanMobile) || password.length > 128) {
      return res.status(401).json({
        error: 'Invalid mobile number or password.',
      });
    }

    const user = await findUserByMobile(cleanMobile);

    if (!user) {
      if (!isDatabaseConnected()) {
        const fallbackUsers = await getAllUsers();
        if (fallbackUsers.length === 0) {
          console.warn('[Auth Login] Rejected (503): database disconnected and user store is empty.');
          return res.status(503).json({
            error: 'Authentication service is unavailable because the database is not connected.',
          });
        }
      }
      console.warn(
        `[Auth Login] Rejected (401): user not found (storage=${isDatabaseConnected() ? 'mysql' : 'json-fallback'}).`
      );
      return res.status(401).json({
        error: 'Invalid mobile number or password.',
      });
    }

    const isBcrypt =
      user.password &&
      (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'));
    const isPasswordValid = isBcrypt
      ? await bcrypt.compare(password, user.password)
      : password === user.password;

    if (!isPasswordValid) {
      console.warn(
        `[Auth Login] Rejected (401): password mismatch (userId=${user.id}, role=${user.role}, hashFormat=${isBcrypt ? 'bcrypt' : 'legacy'}).`
      );
      return res.status(401).json({
        error: 'Invalid mobile number or password.',
      });
    }

    if (user.role !== 'admin' && user.status === 'inactive') {
      console.warn(
        `[Auth Login] Rejected (403): inactive account (userId=${user.id}, role=${user.role}).`
      );
      return res.status(403).json({
        error: 'Your account is currently inactive. Please contact your administrator.',
      });
    }

    // Auto-migrate legacy plain text password to bcrypt hash on successful login
    if (!isBcrypt && user.password) {
      const newHash = await bcrypt.hash(password, 10);
      await updateUser(user.id, { password: newHash });
    }

    const token = jwt.sign(
      {
        id: user.id,
        mobileNumber: user.mobileNumber,
        name: user.name,
        role: user.role,
      },
      secret,
      {
        algorithm: 'HS256',
        expiresIn: remember ? '30d' : '1d',
      }
    );

    return res.json({
      message: 'Login successful.',
      token,
      user: {
        id: user.id,
        name: user.name,
        mobileNumber: user.mobileNumber,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Server error.' });
  }
});

// ==============================
// GET CURRENT USER
// ==============================

router.get('/me', authenticate, (req, res) => {
  return res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      mobileNumber: req.user.mobileNumber,
      email: req.user.email || '',
      role: req.user.role,
    },
  });
});

async function verifyAdminSecurityPin(
  adminUser,
  rawPin,
  missingMessage = 'Security PIN is required.'
) {
  if (typeof rawPin !== 'string') {
    return { ok: false, status: 400, error: missingMessage };
  }
  const cleanPin = rawPin.trim();
  if (!cleanPin) {
    return { ok: false, status: 400, error: missingMessage };
  }
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, status: 400, error: 'Security PIN must be 4 to 6 numeric digits.' };
  }
  if (!adminUser.pin || !String(adminUser.pin).trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Security PIN is not set yet. Please set a Security PIN via Change PIN first.',
    };
  }

  const storedPin = String(adminUser.pin).trim();
  const isPinBcrypt = storedPin.startsWith('$2a$') || storedPin.startsWith('$2b$');
  const isPinValid = isPinBcrypt
    ? await bcrypt.compare(cleanPin, storedPin)
    : cleanPin === storedPin;

  if (!isPinValid) {
    return { ok: false, status: 400, error: 'Incorrect Security PIN.' };
  }

  // Auto-migrate legacy plaintext Security PIN to bcrypt hash on successful match
  if (!isPinBcrypt) {
    const hashedPin = await bcrypt.hash(cleanPin, 10);
    await updateUser(adminUser.id, { pin: hashedPin });
  }

  return { ok: true, cleanPin };
}

// Admin Profile - fetch current admin's profile details
router.get('/profile', authenticate, requireAdmin, async (req, res) => {
  try {
    const adminUser = await findUserById(req.user.id);
    if (!adminUser) {
      return res.status(404).json({ error: 'Admin account not found.' });
    }

    return res.json({
      profile: {
        id: adminUser.id,
        name: adminUser.name,
        mobileNumber: adminUser.mobileNumber,
        email: adminUser.email || '',
        role: adminUser.role,
        hasSecurityPin: Boolean(adminUser.pin && String(adminUser.pin).trim()),
      },
    });
  } catch (err) {
    console.error('Get admin profile error:', err);
    return res.status(500).json({ error: 'Unable to load profile details.' });
  }
});

// Admin Profile - verify Security PIN when clicking Edit Profile
router.post('/verify-pin', authenticate, requireAdmin, sensitiveAccountRateLimiter, async (req, res) => {
  try {
    const currentAdmin = await findUserById(req.user.id);
    if (!currentAdmin) {
      return res.status(404).json({ error: 'Admin account not found.' });
    }

    const pinCheck = await verifyAdminSecurityPin(
      currentAdmin,
      req.body?.securityPin,
      'Security PIN is required to edit profile details.'
    );
    if (!pinCheck.ok) {
      return res.status(pinCheck.status).json({ error: pinCheck.error });
    }

    return res.json({
      verified: true,
      message: 'Security PIN verified.',
    });
  } catch (err) {
    console.error('Verify admin PIN error:', err);
    return res.status(500).json({ error: 'Unable to verify Security PIN right now.' });
  }
});

// Admin Profile - update name, email, and mobile number with Security PIN verification
router.put('/profile', authenticate, requireAdmin, sensitiveAccountRateLimiter, async (req, res) => {
  try {
    const { name: rawName, email: rawEmail, mobileNumber: rawMobile, securityPin: rawPin } = req.body || {};

    if (typeof rawName !== 'string') {
      return res.status(400).json({ error: 'Full name must be a valid string.' });
    }
    const cleanName = rawName.trim();
    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
    }

    if (typeof rawEmail !== 'string') {
      return res.status(400).json({ error: 'Email address must be a valid string.' });
    }
    const cleanEmail = rawEmail.trim();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Email address is required.' });
    }
    if (cleanEmail.length > 150 || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const normalizedEmail = cleanEmail.toLowerCase();

    if (typeof rawMobile !== 'string' && typeof rawMobile !== 'number') {
      return res.status(400).json({ error: 'Mobile number must be a valid 10-digit number.' });
    }
    const cleanMobile = String(rawMobile).trim();
    if (!/^\d{10}$/.test(cleanMobile)) {
      return res.status(400).json({ error: 'Mobile number must contain exactly 10 digits.' });
    }

    const currentAdmin = await findUserById(req.user.id);
    if (!currentAdmin) {
      return res.status(404).json({ error: 'Admin account not found.' });
    }

    const pinCheck = await verifyAdminSecurityPin(
      currentAdmin,
      rawPin,
      'Security PIN is required to update profile details.'
    );
    if (!pinCheck.ok) {
      return res.status(pinCheck.status).json({ error: pinCheck.error });
    }

    const allUsers = await getAllUsers();
    const duplicateEmailUser = allUsers.find(
      (u) =>
        Number(u.id) !== Number(req.user.id) &&
        String(u.email || '').trim().toLowerCase() === normalizedEmail
    );
    if (duplicateEmailUser) {
      return res.status(409).json({
        error: 'This email address is already in use by another account.',
      });
    }

    const duplicateMobileUser = allUsers.find(
      (u) =>
        Number(u.id) !== Number(req.user.id) &&
        String(u.mobileNumber || '').trim() === cleanMobile
    );
    if (duplicateMobileUser) {
      return res.status(409).json({
        error: 'This mobile number is already registered to another account.',
      });
    }

    const updatedUser = await updateUser(req.user.id, {
      name: cleanName,
      email: normalizedEmail,
      mobileNumber: cleanMobile,
    });
    if (!updatedUser) {
      return res.status(500).json({ error: 'Failed to update admin profile.' });
    }

    return res.json({
      message: 'Profile updated successfully.',
      profile: {
        id: updatedUser.id,
        name: updatedUser.name,
        mobileNumber: updatedUser.mobileNumber,
        email: updatedUser.email || '',
        role: updatedUser.role,
        hasSecurityPin: Boolean(updatedUser.pin && String(updatedUser.pin).trim()),
      },
    });
  } catch (err) {
    console.error('Update admin profile error:', err);
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        error: 'This email or mobile number is already in use by another account.',
      });
    }
    return res.status(500).json({ error: 'Unable to update profile right now. Please try again.' });
  }
});

// ==============================
// FORGOT PASSWORD (Secure Reset Request -> Admin Notification)
// ==============================

router.post('/forgot-password', forgotRateLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim() : '';

    if (!cleanEmail || cleanEmail.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        error: 'Please provide a valid registered email address.',
      });
    }

    const user = await findUserByEmail(cleanEmail);
    if (user) {
      try {
        createChannelNotification({
          channel: 'email',
          senderId: user.id,
          senderName: user.name || cleanEmail,
          senderRole: user.role || 'employee',
          recipientName: 'Admin',
          title: `Password reset request from ${user.name || cleanEmail}`,
          message: `${user.name || 'User'} (${cleanEmail}) requested a password reset. Please update their password in Employee Management (or verify out-of-band).`,
          contactInfo: cleanEmail,
        });
      } catch (notifErr) {
        console.error('Failed to record password reset request notification:', notifErr);
      }
    }

    // Always return generic response to prevent account email enumeration
    // and never overwrite credentials without verified OTP/admin action.
    return res.json({
      message:
        'If an account matches that email, a password reset request has been sent to your RI-Desk administrator.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ error: 'Failed to process password reset request.' });
  }
});

// ==============================
// CHANGE PASSWORD (Authenticated + Current Password Required)
// ==============================

router.post('/change-password', authenticate, sensitiveAccountRateLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword.trim() || currentPassword.length > 128) {
      return res.status(400).json({
        error: 'Current password is required.',
      });
    }

    if (
      typeof newPassword !== 'string' ||
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return res.status(400).json({
        error: 'New password must be between 8 and 128 characters long.',
      });
    }

    const user = await findUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isBcrypt =
      user.password &&
      (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'));
    const isCurrentValid = isBcrypt
      ? await bcrypt.compare(currentPassword, user.password)
      : currentPassword === user.password;

    if (!isCurrentValid) {
      return res.status(400).json({
        error: 'Current password is incorrect.',
      });
    }

    const hashedPassword = await bcrypt.hash(String(newPassword), 10);
    await updateUser(user.id, { password: hashedPassword });

    void dispatchEventNotification({
      eventKey: 'change_password',
      recipient: {
        name: user.name,
        email: user.email,
        mobileNumber: user.mobileNumber,
      },
      data: {
        name: user.name,
        email: user.email,
        mobileNumber: user.mobileNumber,
      },
      triggeredBy: user.name || user.mobileNumber || 'User',
    }).catch((notifErr) => {
      console.error('Change password notification failed:', notifErr);
    });

    return res.json({
      message: 'Password changed successfully.',
    });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ error: 'Failed to change password.' });
  }
});

// ==============================
// CHANGE PIN (Authenticated + Current Password Required)
// ==============================

router.post('/change-pin', authenticate, sensitiveAccountRateLimiter, async (req, res) => {
  try {
    const { currentPassword, newPin } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword.trim() || currentPassword.length > 128) {
      return res.status(400).json({
        error: 'Current password is required to update PIN.',
      });
    }

    const cleanPin = typeof newPin === 'string' ? newPin.trim() : '';
    if (!/^\d{4,6}$/.test(cleanPin)) {
      return res.status(400).json({
        error: 'New PIN must be 4 to 6 numeric digits.',
      });
    }

    const user = await findUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isBcrypt =
      user.password &&
      (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'));
    const isCurrentValid = isBcrypt
      ? await bcrypt.compare(currentPassword, user.password)
      : currentPassword === user.password;

    if (!isCurrentValid) {
      return res.status(400).json({
        error: 'Current password is incorrect.',
      });
    }

    const hashedPin = await bcrypt.hash(cleanPin, 10);
    await updateUser(user.id, { pin: hashedPin });

    void dispatchEventNotification({
      eventKey: 'change_pin',
      recipient: {
        name: user.name,
        email: user.email,
        mobileNumber: user.mobileNumber,
      },
      data: {
        name: user.name,
        email: user.email,
        mobileNumber: user.mobileNumber,
      },
      triggeredBy: user.name || user.mobileNumber || 'User',
    }).catch((notifErr) => {
      console.error('Change PIN notification failed:', notifErr);
    });

    return res.json({
      message: 'Security PIN updated successfully.',
    });
  } catch (error) {
    console.error('Change PIN error:', error);
    return res.status(500).json({ error: 'Failed to update security PIN.' });
  }
});

// ==============================
// LOGIN OTP REQUEST & VERIFICATION
// ==============================

router.post('/request-login-otp', loginRateLimiter, async (req, res) => {
  try {
    if (!String(process.env.JWT_SECRET || '').trim()) {
      return res.status(500).json({ error: 'Server authentication configuration error.' });
    }

    const parsed = parseOtpIdentifier(req.body || {});
    if (!parsed) {
      return res.status(400).json({
        error: 'Please enter a valid 10-digit mobile number or email address.',
      });
    }

    const user = await findUserByOtpIdentifier(parsed);
    if (user && String(user.status || '').toLowerCase() === 'active') {
      pruneExpiredOtpEntries();
      const otp = String(crypto.randomInt(100000, 1000000));
      loginOtpStore.set(parsed.storeKey, {
        otpHash: hashOtpCode(parsed.storeKey, otp),
        expiresAt: Date.now() + OTP_EXPIRY_MS,
        attempts: 0,
      });

      void dispatchEventNotification({
        eventKey: 'login_otp',
        recipient: {
          name: user.name,
          email: user.email,
          mobileNumber: user.mobileNumber,
        },
        data: {
          name: user.name,
          email: user.email,
          mobileNumber: user.mobileNumber,
          otp,
          expiresIn: '10 minutes',
        },
        triggeredBy: user.name || parsed.value,
      }).catch((notifErr) => {
        console.error('Login OTP notification failed:', notifErr);
      });
    }

    return res.json({
      message: 'OTP sent to your registered mobile number or email.',
    });
  } catch (error) {
    console.error('Request login OTP error:', error);
    return res.status(500).json({ error: 'Failed to send login OTP.' });
  }
});

router.post('/verify-login-otp', loginRateLimiter, async (req, res) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ error: 'Server authentication configuration error.' });
    }

    const { otp, remember = true } = req.body || {};
    const parsed = parseOtpIdentifier(req.body || {});
    const cleanOtp = typeof otp === 'string' ? otp.trim() : String(otp || '').trim();

    if (!parsed || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        error: 'Valid 10-digit mobile number or email address and 6-digit OTP are required.',
      });
    }

    const challenge = loginOtpStore.get(parsed.storeKey);
    if (!challenge || challenge.expiresAt < Date.now()) {
      loginOtpStore.delete(parsed.storeKey);
      return res.status(401).json({ error: 'OTP has expired or was not requested.' });
    }

    challenge.attempts += 1;
    if (challenge.attempts > MAX_OTP_ATTEMPTS) {
      loginOtpStore.delete(parsed.storeKey);
      return res.status(429).json({
        error: 'Too many invalid OTP attempts. Please request a new OTP.',
      });
    }

    const submittedHash = hashOtpCode(parsed.storeKey, cleanOtp);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(challenge.otpHash, 'utf8'),
      Buffer.from(submittedHash, 'utf8')
    );

    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid OTP code.' });
    }

    const user = await findUserByOtpIdentifier(parsed);
    if (!user || String(user.status || '').toLowerCase() !== 'active') {
      loginOtpStore.delete(parsed.storeKey);
      return res.status(403).json({
        error: 'Your account is inactive. Please contact Admin.',
      });
    }

    loginOtpStore.delete(parsed.storeKey);

    const payload = {
      id: user.id,
      name: user.name,
      email: user.email || '',
      mobileNumber: user.mobileNumber,
      role: user.role,
    };

    const token = jwt.sign(payload, secret, {
      algorithm: 'HS256',
      expiresIn: remember ? '7d' : '1d',
    });

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email || '',
        mobileNumber: user.mobileNumber,
        role: user.role,
        designation: user.designation || '',
        status: user.status,
      },
    });
  } catch (error) {
    console.error('Verify login OTP error:', error);
    return res.status(500).json({ error: 'Failed to verify login OTP.' });
  }
});

export default router;
