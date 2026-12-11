import express from 'express';
import { requireAdmin } from '../middleware/verifyToken.js';
import { getEmailSettings } from '../utils/emailSettingsStore.js';
import { getWhatsAppSettings, isWhatsAppConfigured } from '../utils/whatsappSettingsStore.js';
import {
  EVENT_MAP,
  NOTIFICATION_PLACEHOLDERS,
  getAllNotificationEventSettings,
  getNotificationDeliveryHistory,
  updateNotificationEventSetting,
} from '../utils/notificationSettingsStore.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import { EMAIL_REGEX, parsePositiveInt } from '../utils/inputValidation.js';

const router = express.Router();

router.use(requireAdmin);

// GET /api/notification-settings
router.get('/', async (req, res) => {
  try {
    const [events, emailSettings, whatsappSettings] = await Promise.all([
      getAllNotificationEventSettings(),
      getEmailSettings(),
      getWhatsAppSettings(),
    ]);

    res.json({
      events,
      placeholders: NOTIFICATION_PLACEHOLDERS,
      channelsStatus: {
        email: {
          enabled: Boolean(emailSettings?.enabled),
          configured: Boolean(
            emailSettings?.host && emailSettings?.port && emailSettings?.username
          ),
        },
        whatsapp: {
          enabled: Boolean(whatsappSettings?.enabled),
          configured: isWhatsAppConfigured(whatsappSettings),
          providerMode: whatsappSettings?.providerMode || 'gateway',
        },
      },
    });
  } catch (err) {
    console.error('Error fetching notification settings:', err);
    res.status(500).json({ error: 'Failed to load notification settings.' });
  }
});

// GET /api/notification-settings/history
router.get('/history', async (req, res) => {
  try {
    const { eventKey = '', channel = '', status = '', limit = '100' } = req.query || {};

    if (
      typeof eventKey !== 'string' ||
      typeof channel !== 'string' ||
      typeof status !== 'string' ||
      typeof limit !== 'string'
    ) {
      return res.status(400).json({ error: 'Invalid query filter parameters.' });
    }

    const cleanEvent = eventKey.trim();
    const cleanChannel = channel.trim().toLowerCase();
    const cleanStatus = status.trim().toLowerCase();

    if (cleanEvent && !EVENT_MAP.has(cleanEvent)) {
      return res.status(400).json({ error: 'Invalid notification event filter.' });
    }
    if (cleanChannel && cleanChannel !== 'email' && cleanChannel !== 'whatsapp') {
      return res.status(400).json({ error: 'Invalid notification platform filter.' });
    }
    if (cleanStatus && !['sent', 'failed', 'skipped'].includes(cleanStatus)) {
      return res.status(400).json({ error: 'Invalid notification status filter.' });
    }

    const parsedLimit = parsePositiveInt(limit, { min: 1, max: 250 });
    if (limit.trim() !== '' && !parsedLimit) {
      return res.status(400).json({ error: 'Limit must be an integer between 1 and 250.' });
    }

    const history = await getNotificationDeliveryHistory({
      eventKey: cleanEvent,
      channel: cleanChannel,
      status: cleanStatus,
      limit: parsedLimit || 100,
    });
    res.json({ history });
  } catch (err) {
    console.error('Error fetching notification history:', err);
    res.status(500).json({ error: 'Failed to load notification history.' });
  }
});

// PATCH /api/notification-settings/:eventKey/toggle
router.patch('/:eventKey/toggle', async (req, res) => {
  try {
    const { eventKey } = req.params;
    if (!EVENT_MAP.has(eventKey)) {
      return res.status(404).json({ error: 'Notification event not found.' });
    }

    const channel = String(req.body?.channel || '').trim().toLowerCase();
    const enabled = req.body?.enabled;

    if (channel !== 'email' && channel !== 'whatsapp') {
      return res.status(400).json({ error: 'channel must be either "email" or "whatsapp".' });
    }
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean.' });
    }

    const updates =
      channel === 'email' ? { emailEnabled: enabled } : { whatsappEnabled: enabled };
    const updated = await updateNotificationEventSetting(
      eventKey,
      updates,
      req.user?.name || req.user?.mobileNumber || 'Admin'
    );

    res.json({
      message: `${updated.label} ${channel === 'email' ? 'Email' : 'WhatsApp'} notifications ${
        enabled ? 'enabled' : 'disabled'
      }.`,
      event: updated,
    });
  } catch (err) {
    console.error('Error toggling notification channel:', err);
    res.status(500).json({ error: 'Failed to toggle notification channel.' });
  }
});

// PUT /api/notification-settings/:eventKey
router.put('/:eventKey', async (req, res) => {
  try {
    const { eventKey } = req.params;
    if (!EVENT_MAP.has(eventKey)) {
      return res.status(404).json({ error: 'Notification event not found.' });
    }

    const {
      emailEnabled,
      whatsappEnabled,
      emailSubject,
      emailHtmlBody,
      whatsappBody,
    } = req.body || {};

    if (emailSubject !== undefined) {
      if (typeof emailSubject !== 'string') {
        return res.status(400).json({ error: 'Email subject must be a text string.' });
      }
      const subj = emailSubject.trim();
      if (!subj) {
        return res.status(400).json({ error: 'Email subject cannot be empty.' });
      }
      if (subj.length > 500) {
        return res.status(400).json({ error: 'Email subject cannot exceed 500 characters.' });
      }
    }

    if (emailHtmlBody !== undefined) {
      if (typeof emailHtmlBody !== 'string') {
        return res.status(400).json({ error: 'Email message content must be a text string.' });
      }
      const msg = emailHtmlBody.trim();
      if (!msg) {
        return res.status(400).json({ error: 'Email message content cannot be empty.' });
      }
      if (msg.length > 165) {
        return res
          .status(400)
          .json({ error: 'Email message content cannot exceed 165 characters.' });
      }
    }

    if (whatsappBody !== undefined) {
      if (typeof whatsappBody !== 'string') {
        return res.status(400).json({ error: 'WhatsApp message content must be a text string.' });
      }
      const wa = whatsappBody.trim();
      if (!wa) {
        return res.status(400).json({ error: 'WhatsApp message content cannot be empty.' });
      }
      if (wa.length > 165) {
        return res
          .status(400)
          .json({ error: 'WhatsApp message content cannot exceed 165 characters.' });
      }
    }

    const updates = {};
    if (typeof emailEnabled === 'boolean') updates.emailEnabled = emailEnabled;
    if (typeof whatsappEnabled === 'boolean') updates.whatsappEnabled = whatsappEnabled;
    if (emailSubject !== undefined) updates.emailSubject = String(emailSubject).trim();
    if (emailHtmlBody !== undefined) updates.emailHtmlBody = String(emailHtmlBody);
    if (whatsappBody !== undefined) updates.whatsappBody = String(whatsappBody);

    const updated = await updateNotificationEventSetting(
      eventKey,
      updates,
      req.user?.name || req.user?.mobileNumber || 'Admin'
    );

    res.json({
      message: `Notification template saved for "${updated.label}".`,
      event: updated,
    });
  } catch (err) {
    console.error('Error updating notification template:', err);
    res.status(500).json({ error: 'Failed to save notification template.' });
  }
});

// POST /api/notification-settings/test
router.post('/test', async (req, res) => {
  try {
    const {
      eventKey = 'login_otp',
      channel = 'both',
      recipientEmail = '',
      recipientMobile = '',
      sampleName = '',
      sampleCompanyName = '',
    } = req.body || {};

    if (!EVENT_MAP.has(eventKey)) {
      return res.status(400).json({ error: 'Please select a valid notification event.' });
    }

    const normalizedChannel = String(channel || 'both').trim().toLowerCase();
    if (!['email', 'whatsapp', 'both'].includes(normalizedChannel)) {
      return res.status(400).json({ error: 'channel must be "email", "whatsapp", or "both".' });
    }

    const cleanEmail = String(recipientEmail || '').trim();
    const cleanMobileDigits = String(recipientMobile || '').replace(/\D+/g, '');

    if (
      (normalizedChannel === 'email' || normalizedChannel === 'both') &&
      (!cleanEmail || !EMAIL_REGEX.test(cleanEmail))
    ) {
      return res.status(400).json({ error: 'Please enter a valid recipient email address.' });
    }

    if (
      (normalizedChannel === 'whatsapp' || normalizedChannel === 'both') &&
      cleanMobileDigits.length < 10
    ) {
      return res.status(400).json({ error: 'Please enter a valid 10+ digit WhatsApp mobile number.' });
    }

    const channels =
      normalizedChannel === 'both' ? ['email', 'whatsapp'] : [normalizedChannel];

    const outcome = await dispatchEventNotification({
      eventKey,
      recipient: {
        name: String(sampleName || req.user?.name || 'Test Recipient').trim(),
        email: cleanEmail,
        mobileNumber: cleanMobileDigits || '9999999999',
        companyName: String(sampleCompanyName || 'Rambhiya Infotech (RI-Desk)').trim(),
      },
      data: {
        name: String(sampleName || req.user?.name || 'Test Recipient').trim(),
        email: cleanEmail || 'test@example.com',
        mobileNumber: cleanMobileDigits || '9999999999',
        companyName: String(sampleCompanyName || 'Rambhiya Infotech (RI-Desk)').trim(),
        otp: eventKey === 'login_otp' ? '482910' : '',
        expiresIn: '10 minutes',
        designation: 'Support Engineer',
      },
      triggeredBy: req.user?.name || req.user?.mobileNumber || 'Admin',
      isTest: true,
      channels,
    });

    const selectedStatuses = channels.map((ch) => outcome.results?.[ch]?.status);
    const anySent = selectedStatuses.includes('sent');
    const allSent = selectedStatuses.every((st) => st === 'sent');

    if (!anySent) {
      const errorReasons = channels
        .map((ch) => {
          const r = outcome.results?.[ch];
          return r?.error ? `${ch.toUpperCase()}: ${r.error}` : null;
        })
        .filter(Boolean)
        .join(' | ');

      return res.status(400).json({
        error: errorReasons || 'Test notification failed.',
        results: outcome.results,
      });
    }

    res.json({
      message: allSent
        ? 'Test notification sent successfully.'
        : 'Test notification partially sent (check channel status details).',
      results: outcome.results,
    });
  } catch (err) {
    console.error('Error sending test notification:', err);
    res.status(500).json({ error: 'Failed to process test notification request.' });
  }
});

export default router;
