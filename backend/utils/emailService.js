import nodemailer from 'nodemailer';
import { getEmailSettings } from './emailSettingsStore.js';

/**
 * Builds an explicit validation/configuration error with an HTTP status code.
 */
function createServiceError(message, statusCode = 400, code = 'EMAIL_CONFIG_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Creates a Nodemailer SMTP transporter from saved Email Settings.
 * Respects the `enabled` flag and selects SSL (465) or STARTTLS (TLS) cleanly.
 */
export function createSmtpTransporter(settings = {}) {
  if (!settings.enabled) {
    throw createServiceError(
      'Email notifications are disabled in Extras > Email Settings.',
      400,
      'EMAIL_DISABLED'
    );
  }

  const host = String(settings.host || '').trim();
  const port = Number(settings.port);
  const user = String(settings.username || '').trim();
  const pass = String(settings.password || '');
  const encryption = String(settings.encryption || 'SSL').trim().toUpperCase();

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass) {
    throw createServiceError(
      'Incomplete SMTP configuration. Check Host, Port, Username, and Password in Email Settings.',
      400,
      'EMAIL_CONFIG_INCOMPLETE'
    );
  }

  const useSsl = encryption === 'SSL' || port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure: useSsl,
    ...(useSsl ? {} : { requireTLS: encryption === 'TLS' }),
    auth: {
      user,
      pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

/**
 * Maps Nodemailer/network errors to safe client-facing error messages without exposing secrets.
 */
export function mapSmtpError(error) {
  if (error?.statusCode === 400) {
    return { status: 400, message: error.message, code: error.code || 'EMAIL_CONFIG_ERROR' };
  }

  const errCode = String(error?.code || '').toUpperCase();
  if (errCode === 'EAUTH' || Number(error?.responseCode) === 535) {
    return {
      status: 502,
      message:
        'Gmail SMTP authentication failed. Verify your email address and 16-character Gmail App Password in Email Settings.',
      code: 'EAUTH',
    };
  }

  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'ECONNREFUSED', 'EACCES'].includes(errCode)) {
    return {
      status: 502,
      message: `Unable to reach the configured SMTP server (${errCode}). Check Host, Port, Encryption, and network access.`,
      code: errCode,
    };
  }

  return {
    status: 502,
    message: 'Failed to send email through SMTP server.',
    code: errCode || 'SMTP_SEND_FAILED',
  };
}

/**
 * Sends an email using the saved Email Settings from MySQL / JSON store.
 */
export async function sendEmail({ to, subject, text, html, settings: providedSettings = null }) {
  const settings = providedSettings || (await getEmailSettings());
  const transporter = createSmtpTransporter(settings);

  await transporter.verify();

  const info = await transporter.sendMail({
    from: `"RI-Desk Support" <${settings.username}>`,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });

  return {
    to,
    from: settings.username,
    messageId: info.messageId || '',
    accepted: Array.isArray(info.accepted) ? info.accepted : [],
    rejected: Array.isArray(info.rejected) ? info.rejected : [],
  };
}

/**
 * Sends a diagnostic test email through the configured Gmail/SMTP server.
 */
export async function sendTestEmail({
  to,
  subject = '',
  message = '',
  triggeredBy = 'Admin',
}) {
  const settings = await getEmailSettings();
  const timestamp = new Date().toISOString();
  const finalSubject = String(subject || '').trim() || 'RI-Desk Gmail SMTP Test Email';
  const customBody = String(message || '').trim();

  const text = [
    'RI-Desk SMTP Email Delivery Test',
    '',
    customBody || 'This is a test email confirming your RI-Desk Gmail SMTP configuration is working.',
    '',
    `Recipient: ${to}`,
    `Sender: ${settings.username}`,
    `SMTP Server: ${settings.host}:${settings.port} (${settings.encryption})`,
    `Triggered By: ${triggeredBy}`,
    `Sent At: ${timestamp}`,
  ].join('\n');

  const delivery = await sendEmail({
    to,
    subject: finalSubject,
    text,
    settings,
  });

  return {
    ...delivery,
    sentAt: timestamp,
  };
}
