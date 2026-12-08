import express from 'express';
import { requireAdmin } from '../middleware/verifyToken.js';
import {
  VALID_REQUEST_TYPES,
  getWhatsAppSettings,
  updateWhatsAppSettings,
} from '../utils/whatsappSettingsStore.js';
import {
  VALID_EMAIL_PROVIDERS,
  VALID_EMAIL_ENCRYPTIONS,
  getEmailSettings,
  updateEmailSettings,
  toPublicEmailSettings,
} from '../utils/emailSettingsStore.js';
import { sendTestEmail, mapSmtpError } from '../utils/emailService.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const router = express.Router();

function isValidHttpUrlWithPlaceholders(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  // Temporarily swap template keywords so URL parser accepts placeholders inside query/path
  const substituted = trimmed
    .replaceAll('[MOBILE_NO]', '9999999999')
    .replaceAll('[CONTENT]', 'test');
  try {
    const parsed = new URL(substituted);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateWhatsAppPayload(body = {}) {
  const errors = {};
  const cleaned = {};

  if (body.enabled !== undefined) {
    cleaned.enabled = Boolean(body.enabled);
  }

  if (body.requestType !== undefined) {
    const requestType = String(body.requestType || 'GET').trim().toUpperCase();
    if (!VALID_REQUEST_TYPES.has(requestType)) {
      errors.requestType = 'Request Type must be GET or POST.';
    } else {
      cleaned.requestType = requestType;
    }
  }

  if (body.apiUrl !== undefined || body.requireUrl) {
    const apiUrl = String(body.apiUrl || '').trim();
    if (body.requireUrl && !apiUrl) {
      errors.apiUrl = 'API URL is required.';
    } else if (apiUrl.length > 1000) {
      errors.apiUrl = 'API URL cannot exceed 1000 characters.';
    } else if (apiUrl && !isValidHttpUrlWithPlaceholders(apiUrl)) {
      errors.apiUrl = 'API URL must be a valid http:// or https:// link.';
    } else if (body.apiUrl !== undefined) {
      cleaned.apiUrl = apiUrl;
    }
  }

  return { errors, cleaned };
}

function validateEmailPayload(body = {}, existing = {}) {
  const errors = {};
  const cleaned = {};
  const requireFields = Boolean(body.requireFields);

  if (body.enabled !== undefined) {
    cleaned.enabled = Boolean(body.enabled);
  }

  if (body.provider !== undefined || requireFields) {
    const providerRaw = String(body.provider || 'SMTP').trim();
    const matched = Array.from(VALID_EMAIL_PROVIDERS).find(
      (p) => p.toLowerCase() === providerRaw.toLowerCase()
    );
    if (!matched) {
      errors.provider = 'Please select a valid Email Provider.';
    } else {
      cleaned.provider = matched;
    }
  }

  if (body.host !== undefined || requireFields) {
    const host = String(body.host || '').trim();
    if (requireFields && !host) {
      errors.host = 'SMTP Host is required.';
    } else if (host.length > 255) {
      errors.host = 'SMTP Host cannot exceed 255 characters.';
    } else if (host && /\s/.test(host)) {
      errors.host = 'SMTP Host cannot contain spaces.';
    } else if (body.host !== undefined) {
      cleaned.host = host;
    }
  }

  if (body.port !== undefined || requireFields) {
    const portStr = String(body.port ?? '').trim();
    if (requireFields && !portStr) {
      errors.port = 'SMTP Port is required.';
    } else if (portStr) {
      const portNum = Number(portStr);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        errors.port = 'Port must be a valid number between 1 and 65535.';
      } else {
        cleaned.port = String(portNum);
      }
    } else if (body.port !== undefined) {
      cleaned.port = '';
    }
  }

  if (body.username !== undefined || requireFields) {
    const username = String(body.username || '').trim();
    if (requireFields && !username) {
      errors.username = 'Email Username is required.';
    } else if (username.length > 255) {
      errors.username = 'Username cannot exceed 255 characters.';
    } else if (body.username !== undefined) {
      cleaned.username = username;
    }
  }

  if (body.password !== undefined || requireFields) {
    const password = String(body.password ?? '');
    if (requireFields && !password && !existing.password) {
      errors.password = 'Email Password is required.';
    } else if (password.length > 500) {
      errors.password = 'Password cannot exceed 500 characters.';
    } else if (password !== '') {
      cleaned.password = password;
    }
  }

  if (body.encryption !== undefined || requireFields) {
    const encryption = String(body.encryption || 'SSL').trim().toUpperCase();
    if (!VALID_EMAIL_ENCRYPTIONS.has(encryption)) {
      errors.encryption = 'Encryption must be SSL or TLS.';
    } else {
      cleaned.encryption = encryption;
    }
  }

  return { errors, cleaned };
}

function validateNotificationFormatPayload(body = {}, { includeSubject = false } = {}) {
  const errors = {};
  const notificationFormat = String(body.notificationFormat ?? '').trim();
  const notificationSubject = String(body.notificationSubject ?? '').trim();

  if (includeSubject && notificationSubject.length > 255) {
    errors.notificationSubject = 'Subject cannot exceed 255 characters.';
  }

  if (!notificationFormat) {
    errors.notificationFormat = 'Notification message is required.';
  } else if (notificationFormat.length < 3) {
    errors.notificationFormat = 'Notification message must be at least 3 characters.';
  } else if (notificationFormat.length > 165) {
    errors.notificationFormat = 'Notification message cannot exceed 165 characters.';
  }

  return {
    errors,
    cleaned: includeSubject
      ? { notificationSubject, notificationFormat }
      : { notificationFormat },
  };
}

// ── WhatsApp Settings Routes ──

router.get('/whatsapp', requireAdmin, async (req, res) => {
  try {
    const settings = await getWhatsAppSettings();
    return res.json({ settings });
  } catch (error) {
    console.error('Fetch WhatsApp settings error:', error);
    return res.status(500).json({ error: 'Failed to load Personal WhatsApp settings.' });
  }
});

router.put('/whatsapp', requireAdmin, async (req, res) => {
  try {
    const { errors, cleaned } = validateWhatsAppPayload(req.body || {});
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const updated = await updateWhatsAppSettings({
      ...cleaned,
      updatedBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.json({
      message: 'Personal WhatsApp settings updated successfully.',
      settings: updated,
    });
  } catch (error) {
    console.error('Update WhatsApp settings error:', error);
    return res.status(500).json({ error: 'Failed to save Personal WhatsApp settings.' });
  }
});

router.get('/whatsapp/format', requireAdmin, async (req, res) => {
  try {
    const settings = await getWhatsAppSettings();
    return res.json({
      format: {
        notificationFormat: settings.notificationFormat || '',
        updatedBy: settings.updatedBy,
        updatedAt: settings.updatedAt,
      },
      settings,
    });
  } catch (error) {
    console.error('Fetch WhatsApp notification format error:', error);
    return res.status(500).json({ error: 'Failed to load WhatsApp notification format.' });
  }
});

router.put('/whatsapp/format', requireAdmin, async (req, res) => {
  try {
    const { errors, cleaned } = validateNotificationFormatPayload(req.body || {});
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const updated = await updateWhatsAppSettings({
      notificationFormat: cleaned.notificationFormat,
      updatedBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.json({
      message: 'WhatsApp notification format saved successfully.',
      format: {
        notificationFormat: updated.notificationFormat || '',
        updatedBy: updated.updatedBy,
        updatedAt: updated.updatedAt,
      },
      settings: updated,
    });
  } catch (error) {
    console.error('Save WhatsApp notification format error:', error);
    return res.status(500).json({ error: 'Failed to save WhatsApp notification format.' });
  }
});

// ── Email Settings Routes ──

router.get('/email', requireAdmin, async (req, res) => {
  try {
    const settings = await getEmailSettings();
    return res.json({ settings: toPublicEmailSettings(settings) });
  } catch (error) {
    console.error('Fetch Email settings error:', error);
    return res.status(500).json({ error: 'Failed to load Email settings.' });
  }
});

router.put('/email', requireAdmin, async (req, res) => {
  try {
    const existing = await getEmailSettings();
    const { errors, cleaned } = validateEmailPayload(req.body || {}, existing);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const updated = await updateEmailSettings({
      ...cleaned,
      updatedBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.json({
      message: 'Email settings updated successfully.',
      settings: toPublicEmailSettings(updated),
    });
  } catch (error) {
    console.error('Update Email settings error:', error);
    return res.status(500).json({ error: 'Failed to save Email settings.' });
  }
});

router.get('/email/format', requireAdmin, async (req, res) => {
  try {
    const settings = await getEmailSettings();
    return res.json({
      format: {
        notificationSubject: settings.notificationSubject || '',
        notificationFormat: settings.notificationFormat || '',
        updatedBy: settings.updatedBy,
        updatedAt: settings.updatedAt,
      },
      settings: toPublicEmailSettings(settings),
    });
  } catch (error) {
    console.error('Fetch Email notification format error:', error);
    return res.status(500).json({ error: 'Failed to load Email notification format.' });
  }
});

router.put('/email/format', requireAdmin, async (req, res) => {
  try {
    const { errors, cleaned } = validateNotificationFormatPayload(req.body || {}, {
      includeSubject: true,
    });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ error: Object.values(errors)[0], errors });
    }

    const updated = await updateEmailSettings({
      notificationSubject: cleaned.notificationSubject,
      notificationFormat: cleaned.notificationFormat,
      updatedBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.json({
      message: 'Email notification format saved successfully.',
      format: {
        notificationSubject: updated.notificationSubject || '',
        notificationFormat: updated.notificationFormat || '',
        updatedBy: updated.updatedBy,
        updatedAt: updated.updatedAt,
      },
      settings: toPublicEmailSettings(updated),
    });
  } catch (error) {
    console.error('Save Email notification format error:', error);
    return res.status(500).json({ error: 'Failed to save Email notification format.' });
  }
});

// POST /api/extras/email/test - Send a real test email using saved SMTP settings (admin only)
router.post('/email/test', requireAdmin, async (req, res) => {
  try {
    const rawRecipient =
      req.body?.to ?? req.body?.email ?? req.body?.recipientEmail ?? '';
    const recipient = String(rawRecipient).trim();
    const subject =
      req.body?.subject !== undefined ? String(req.body.subject).trim() : '';
    const message =
      req.body?.message !== undefined ? String(req.body.message).trim() : '';

    if (!recipient || recipient.length > 254 || !EMAIL_REGEX.test(recipient)) {
      return res.status(400).json({
        error: 'Please provide a valid recipient email address.',
        errors: { to: 'Please provide a valid recipient email address.' },
      });
    }

    if (subject.length > 255) {
      return res.status(400).json({
        error: 'Subject cannot exceed 255 characters.',
        errors: { subject: 'Subject cannot exceed 255 characters.' },
      });
    }

    if (message.length > 1000) {
      return res.status(400).json({
        error: 'Message cannot exceed 1000 characters.',
        errors: { message: 'Message cannot exceed 1000 characters.' },
      });
    }

    const delivery = await sendTestEmail({
      to: recipient,
      subject,
      message,
      triggeredBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    });

    return res.json({
      message: `Test email sent successfully to ${delivery.to}.`,
      delivery,
    });
  } catch (error) {
    const safeError = mapSmtpError(error);
    if (safeError.status >= 500) {
      console.error('Send test email error:', safeError.code, error?.message || '');
    }
    return res.status(safeError.status).json({
      error: safeError.message,
      code: safeError.code,
    });
  }
});

export default router;
