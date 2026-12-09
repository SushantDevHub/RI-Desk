import crypto from 'crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import {
  findUserByMobile,
  findUserByEmail,
  findUserById,
  updateUser,
} from '../utils/userStore.js';
import { createChannelNotification } from '../utils/notificationStore.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import { authenticate } from '../middleware/verifyToken.js';
import { createRateLimiter } from '../modules/tickets/rateLimiter.js';

const router = express.Router();

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const loginOtpStore = new Map();

function hashOtpCode(mobileNumber, otp) {
  const secret = process.env.JWT_SECRET || 'ri_desk_otp_salt';
  return crypto
    .createHmac('sha256', secret)
    .update(`${mobileNumber}:${otp}`)
    .digest('hex');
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

    const cleanMobile = mobileNumber.trim().slice(0, 20);
    if (password.length > 128) {
      return res.status(401).json({
        error: 'Invalid mobile number or password.',
      });
    }

    const user = await findUserByMobile(cleanMobile);

    if (!user) {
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
      return res.status(401).json({
        error: 'Invalid mobile number or password.',
      });
    }

    if (user.role !== 'admin' && user.status === 'inactive') {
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
      role: req.user.role,
    },
  });
});

// ==============================
// FORGOT PASSWORD (Secure Reset Request -> Admin Notification)
// ==============================

router.post('/forgot-password', forgotRateLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim() : '';

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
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

router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword.trim()) {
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

router.post('/change-pin', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPin } = req.body || {};

    if (typeof currentPassword !== 'string' || !currentPassword.trim()) {
      return res.status(400).json({
        error: 'Current password is required to update PIN.',
      });
    }

    const cleanPin = typeof newPin === 'string' ? newPin.trim() : String(newPin || '').trim();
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
    const { mobileNumber } = req.body || {};
    const cleanMobile = typeof mobileNumber === 'string' ? mobileNumber.trim() : '';

    if (!/^\d{10}$/.test(cleanMobile)) {
      return res.status(400).json({
        error: 'Please enter a valid 10-digit mobile number.',
      });
    }

    const user = await findUserByMobile(cleanMobile);
    if (user && String(user.status || '').toLowerCase() === 'active') {
      const otp = String(crypto.randomInt(100000, 1000000));
      loginOtpStore.set(cleanMobile, {
        otpHash: hashOtpCode(cleanMobile, otp),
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
        triggeredBy: user.name || cleanMobile,
      }).catch((notifErr) => {
        console.error('Login OTP notification failed:', notifErr);
      });
    }

    return res.json({
      message:
        'If an active account matches that mobile number, a login OTP has been dispatched via enabled notification channels.',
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

    const { mobileNumber, otp, remember = true } = req.body || {};
    const cleanMobile = typeof mobileNumber === 'string' ? mobileNumber.trim() : '';
    const cleanOtp = typeof otp === 'string' ? otp.trim() : String(otp || '').trim();

    if (!/^\d{10}$/.test(cleanMobile) || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        error: 'Valid 10-digit mobile number and 6-digit OTP are required.',
      });
    }

    const challenge = loginOtpStore.get(cleanMobile);
    if (!challenge || challenge.expiresAt < Date.now()) {
      loginOtpStore.delete(cleanMobile);
      return res.status(401).json({ error: 'OTP has expired or was not requested.' });
    }

    challenge.attempts += 1;
    if (challenge.attempts > MAX_OTP_ATTEMPTS) {
      loginOtpStore.delete(cleanMobile);
      return res.status(429).json({
        error: 'Too many invalid OTP attempts. Please request a new OTP.',
      });
    }

    const submittedHash = hashOtpCode(cleanMobile, cleanOtp);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(challenge.otpHash, 'utf8'),
      Buffer.from(submittedHash, 'utf8')
    );

    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid OTP code.' });
    }

    const user = await findUserByMobile(cleanMobile);
    if (!user || String(user.status || '').toLowerCase() !== 'active') {
      loginOtpStore.delete(cleanMobile);
      return res.status(403).json({
        error: 'Your account is inactive. Please contact Admin.',
      });
    }

    loginOtpStore.delete(cleanMobile);

    const payload = {
      id: user.id,
      name: user.name,
      email: user.email || '',
      mobileNumber: user.mobileNumber,
      role: user.role,
    };

    const token = jwt.sign(payload, secret, {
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
