import { sendEmail } from './emailService.js';
import { getEmailSettings } from './emailSettingsStore.js';
import { getWhatsAppSettings } from './whatsappSettingsStore.js';
import { sendWhatsAppMessage } from './whatsappService.js';
import {
  COMPANY_NAME_DEFAULT,
  EVENT_MAP,
  addNotificationDeliveryLog,
  getNotificationEventSetting,
} from './notificationSettingsStore.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtmlToPlainText(html = '') {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatNotificationDate(inputDate = new Date()) {
  try {
    const dt = inputDate instanceof Date ? inputDate : new Date(inputDate);
    if (Number.isNaN(dt.getTime())) return new Date().toLocaleString('en-IN');
    return dt.toLocaleString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return new Date().toISOString();
  }
}

export function buildPlaceholderContext(data = {}) {
  return {
    name: String(data.name || 'User').trim() || 'User',
    mobileNumber: String(data.mobileNumber || 'N/A').trim() || 'N/A',
    email: String(data.email || 'N/A').trim() || 'N/A',
    date: String(data.date || formatNotificationDate()),
    companyName: String(data.companyName || COMPANY_NAME_DEFAULT).trim() || COMPANY_NAME_DEFAULT,
    otp: String(data.otp || '').trim(),
    expiresIn: String(data.expiresIn || '10 minutes').trim(),
    designation: String(data.designation || 'Team Member').trim() || 'Team Member',
    ticketId: String(data.ticketId || '').trim(),
    subject: String(data.subject || '').trim(),
    trackingUrl: String(data.trackingUrl || '').trim(),
    secretCode: String(data.secretCode || '').trim(),
  };
}

/**
 * Replaces supported dynamic placeholders ({{name}}, {{mobileNumber}}, {{email}},
 * {{date}}, {{companyName}}, etc.). Never reads or substitutes passwords or PINs.
 */
export function renderNotificationTemplate(template, context, { htmlEscape = false } = {}) {
  const safeContext = buildPlaceholderContext(context);
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, rawKey) => {
    const key = String(rawKey || '').trim();
    if (!Object.prototype.hasOwnProperty.call(safeContext, key)) {
      return match;
    }
    const rawVal = safeContext[key];
    return htmlEscape ? escapeHtml(rawVal) : String(rawVal);
  });
}

function sanitizePreviewForHistory(text, otp, secretCode) {
  let clean = String(text || '').trim();
  if (otp) {
    const escapedOtp = String(otp).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(escapedOtp, 'g'), '******');
  }
  if (secretCode) {
    const escapedSecret = String(secretCode).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(escapedSecret, 'g'), '[SECRET_CODE]');
  }
  return clean.slice(0, 500);
}

/**
 * Dispatches notifications for a domain event independently across enabled channels.
 * Never throws; intended to be safe for background notification delivery.
 */
export async function dispatchEventNotification({
  eventKey,
  recipient = {},
  data = {},
  triggeredBy = 'System',
  isTest = false,
  channels = null, // Optional filter: ['email'] | ['whatsapp'] | ['email', 'whatsapp']
}) {
  const def = EVENT_MAP.get(eventKey);
  if (!def) {
    return { ok: false, error: `Unknown eventKey: ${eventKey}`, results: {} };
  }

  const [eventSetting, emailSettings, whatsappSettings] = await Promise.all([
    getNotificationEventSetting(eventKey),
    getEmailSettings(),
    getWhatsAppSettings(),
  ]);

  const context = buildPlaceholderContext({
    name: data.name ?? recipient.name,
    mobileNumber: data.mobileNumber ?? recipient.mobileNumber ?? recipient.whatsappNumber,
    email: data.email ?? recipient.email,
    date: data.date,
    companyName: data.companyName ?? recipient.companyName,
    otp: data.otp,
    expiresIn: data.expiresIn,
    designation: data.designation ?? recipient.designation,
    ticketId: data.ticketId,
    subject: data.subject,
    trackingUrl: data.trackingUrl,
    secretCode: data.secretCode,
  });

  const renderedEmailSubject = renderNotificationTemplate(eventSetting.emailSubject, context, {
    htmlEscape: false,
  });
  const isRawHtmlTemplate = /<[a-z][\s\S]*>/i.test(String(eventSetting.emailHtmlBody || ''));
  const renderedEmailBodyEscaped = renderNotificationTemplate(eventSetting.emailHtmlBody, context, {
    htmlEscape: true,
  });
  const renderedEmailHtml = isRawHtmlTemplate
    ? renderedEmailBodyEscaped
    : `<div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a;">${renderedEmailBodyEscaped.replace(/\n/g, '<br />')}</div>`;
  const renderedEmailText = isRawHtmlTemplate
    ? stripHtmlToPlainText(renderedEmailHtml)
    : renderNotificationTemplate(eventSetting.emailHtmlBody, context, { htmlEscape: false });
  const renderedWhatsappBody = renderNotificationTemplate(eventSetting.whatsappBody, context, {
    htmlEscape: false,
  });

  const recipientEmail = String(recipient.email || data.email || '').trim();
  const recipientMobile = String(
    recipient.whatsappNumber || recipient.mobileNumber || data.mobileNumber || ''
  ).trim();
  const recipientName = context.name;

  const requestedChannels = Array.isArray(channels)
    ? new Set(channels.map((c) => String(c).toLowerCase()))
    : null;

  const shouldAttemptEmail = isTest
    ? !requestedChannels || requestedChannels.has('email')
    : Boolean(eventSetting.emailEnabled) &&
      Boolean(emailSettings?.enabled) &&
      (!requestedChannels || requestedChannels.has('email'));

  const shouldAttemptWhatsapp = isTest
    ? !requestedChannels || requestedChannels.has('whatsapp')
    : Boolean(eventSetting.whatsappEnabled) &&
      Boolean(whatsappSettings?.enabled) &&
      (!requestedChannels || requestedChannels.has('whatsapp'));

  const tasks = [];
  const results = {
    email: { status: 'skipped', reason: 'Channel disabled' },
    whatsapp: { status: 'skipped', reason: 'Channel disabled' },
  };

  if (shouldAttemptEmail) {
    tasks.push(
      (async () => {
        if (!recipientEmail) {
          if (eventKey === 'ticket_raised' && recipientMobile && !isTest) {
            results.email = { status: 'skipped', reason: 'Email address not provided' };
            return;
          }
          const reason = 'Recipient email address is missing.';
          results.email = { status: 'failed', error: reason };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'email',
            recipient: recipientName || 'Unknown',
            recipientName,
            status: 'failed',
            isTest,
            subject: renderedEmailSubject,
            messagePreview: sanitizePreviewForHistory(renderedEmailText, context.otp, context.secretCode),
            errorMessage: reason,
            triggeredBy,
          });
          return;
        }

        if (!emailSettings?.enabled) {
          const reason = 'Email SMTP is disabled in Extras -> Email Settings.';
          results.email = { status: 'failed', error: reason };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'email',
            recipient: recipientEmail,
            recipientName,
            status: 'failed',
            isTest,
            subject: renderedEmailSubject,
            messagePreview: sanitizePreviewForHistory(renderedEmailText, context.otp, context.secretCode),
            errorMessage: reason,
            triggeredBy,
          });
          return;
        }

        try {
          const info = await sendEmail({
            to: recipientEmail,
            subject: renderedEmailSubject,
            text: renderedEmailText,
            html: renderedEmailHtml,
            settings: emailSettings,
          });
          results.email = {
            status: 'sent',
            recipient: recipientEmail,
            messageId: info?.messageId || '',
          };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'email',
            recipient: recipientEmail,
            recipientName,
            status: 'sent',
            isTest,
            subject: renderedEmailSubject,
            messagePreview: sanitizePreviewForHistory(renderedEmailText, context.otp, context.secretCode),
            triggeredBy,
          });
        } catch (err) {
          const errorMsg = err?.message || 'Email delivery failed';
          results.email = { status: 'failed', recipient: recipientEmail, error: errorMsg };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'email',
            recipient: recipientEmail,
            recipientName,
            status: 'failed',
            isTest,
            subject: renderedEmailSubject,
            messagePreview: sanitizePreviewForHistory(renderedEmailText, context.otp, context.secretCode),
            errorMessage: errorMsg,
            triggeredBy,
          });
        }
      })()
    );
  }

  if (shouldAttemptWhatsapp) {
    tasks.push(
      (async () => {
        if (!recipientMobile) {
          const reason = 'Recipient mobile/WhatsApp number is missing.';
          results.whatsapp = { status: 'failed', error: reason };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'whatsapp',
            recipient: recipientName || 'Unknown',
            recipientName,
            status: 'failed',
            isTest,
            messagePreview: sanitizePreviewForHistory(renderedWhatsappBody, context.otp, context.secretCode),
            errorMessage: reason,
            triggeredBy,
          });
          return;
        }

        if (!whatsappSettings?.enabled) {
          const reason = 'Personal WhatsApp integration is disabled in Extras -> Personal WhatsApp.';
          results.whatsapp = { status: 'failed', error: reason };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'whatsapp',
            recipient: recipientMobile,
            recipientName,
            status: 'failed',
            isTest,
            messagePreview: sanitizePreviewForHistory(renderedWhatsappBody, context.otp, context.secretCode),
            errorMessage: reason,
            triggeredBy,
          });
          return;
        }

        try {
          const info = await sendWhatsAppMessage({
            to: recipientMobile,
            content: renderedWhatsappBody,
            settings: whatsappSettings,
          });
          results.whatsapp = {
            status: 'sent',
            recipient: info.recipient || recipientMobile,
            provider: info.provider,
            messageId: info.messageId || '',
          };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'whatsapp',
            recipient: info.recipient || recipientMobile,
            recipientName,
            status: 'sent',
            isTest,
            messagePreview: sanitizePreviewForHistory(renderedWhatsappBody, context.otp, context.secretCode),
            triggeredBy,
          });
        } catch (err) {
          const errorMsg = err?.message || 'WhatsApp delivery failed';
          results.whatsapp = { status: 'failed', recipient: recipientMobile, error: errorMsg };
          await addNotificationDeliveryLog({
            eventKey,
            eventLabel: def.label,
            channel: 'whatsapp',
            recipient: recipientMobile,
            recipientName,
            status: 'failed',
            isTest,
            messagePreview: sanitizePreviewForHistory(renderedWhatsappBody, context.otp, context.secretCode),
            errorMessage: errorMsg,
            triggeredBy,
          });
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return {
    ok: true,
    eventKey,
    results,
  };
}
