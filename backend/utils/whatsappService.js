import { getWhatsAppSettings } from './whatsappSettingsStore.js';

const REQUEST_TIMEOUT_MS = 15000;

export function normalizeWhatsAppNumber(rawMobile, { forMetaCloud = false } = {}) {
  const digits = String(rawMobile || '').replace(/\D+/g, '');
  if (!digits) return '';

  const defaultCountryCode = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91').replace(
    /\D+/g,
    ''
  );
  if (forMetaCloud && digits.length === 10 && defaultCountryCode) {
    return `${defaultCountryCode}${digits}`;
  }
  return digits;
}

function redactSecretsFromMessage(rawText) {
  return String(rawText || 'WhatsApp request failed')
    .replace(/([?&](?:token|apikey|api_key|key|secret|access_token|password)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .slice(0, 300);
}

function substituteUrlPlaceholders(templateUrl, mobile, content) {
  let resolved = String(templateUrl || '');
  resolved = resolved.replace(/\[MOBILE_NO\]/gi, encodeURIComponent(mobile));
  resolved = resolved.replace(/\[CONTENT\]/gi, encodeURIComponent(content));
  return resolved;
}

function isMetaCloudEndpoint(urlString = '') {
  return /graph\.facebook\.com/i.test(urlString) && /\/messages(?:\?|$)/i.test(urlString);
}

/**
 * Sends a WhatsApp text message using the saved Extras -> Personal WhatsApp
 * configuration (or Meta WhatsApp Cloud API if configured via Graph URL / env token).
 */
export async function sendWhatsAppMessage({ to, content, settings = null }) {
  const activeSettings = settings || (await getWhatsAppSettings());

  if (!activeSettings || !activeSettings.enabled) {
    throw new Error('WhatsApp delivery is disabled in Extras -> Personal WhatsApp Settings.');
  }

  const rawUrl = String(activeSettings.apiUrl || '').trim();
  const providerMode = String(activeSettings.providerMode || 'gateway').trim().toLowerCase();
  const metaToken = String(
    activeSettings.cloudAccessToken ||
      process.env.WHATSAPP_CLOUD_TOKEN ||
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN ||
      ''
  ).trim();
  const metaPhoneId = String(
    activeSettings.cloudPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || ''
  ).trim();

  const textBody = String(content || '').trim();
  if (!textBody) {
    throw new Error('WhatsApp message content is required.');
  }

  const useMetaCloud =
    providerMode === 'meta_cloud' ||
    isMetaCloudEndpoint(rawUrl) ||
    (!rawUrl && Boolean(metaToken && metaPhoneId));

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    if (useMetaCloud) {
      const normalizedTo = normalizeWhatsAppNumber(to, { forMetaCloud: true });
      if (!normalizedTo || normalizedTo.length < 10) {
        throw new Error('Valid recipient mobile/WhatsApp number is required.');
      }

      if (!metaToken || (!metaPhoneId && !isMetaCloudEndpoint(rawUrl))) {
        throw new Error(
          'Meta WhatsApp Cloud API Phone Number ID and Access Token are not configured in Extras -> Personal WhatsApp Settings.'
        );
      }

      const targetUrl = isMetaCloudEndpoint(rawUrl)
        ? rawUrl
        : `https://graph.facebook.com/v19.0/${encodeURIComponent(metaPhoneId)}/messages`;

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${metaToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: normalizedTo,
          type: 'text',
          text: {
            preview_url: false,
            body: textBody,
          },
        }),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const apiError = data?.error?.message || `Meta WhatsApp API HTTP ${response.status}`;
        throw new Error(redactSecretsFromMessage(apiError));
      }

      return {
        ok: true,
        provider: 'meta_cloud_api',
        recipient: normalizedTo,
        messageId: data?.messages?.[0]?.id || '',
      };
    }

    if (!rawUrl) {
      throw new Error(
        'Personal WhatsApp API URL is not configured. Please enter your gateway URL or Meta Cloud API credentials in Extras -> Personal WhatsApp Settings.'
      );
    }

    const normalizedTo = normalizeWhatsAppNumber(to, { forMetaCloud: false });
    if (!normalizedTo || normalizedTo.length < 10) {
      throw new Error('Valid recipient mobile/WhatsApp number is required.');
    }

    const method = activeSettings.requestType === 'POST' ? 'POST' : 'GET';
    const hasPlaceholdersInUrl = /\[(MOBILE_NO|CONTENT)\]/i.test(rawUrl);

    let response;
    if (method === 'GET' || hasPlaceholdersInUrl) {
      const targetUrl = substituteUrlPlaceholders(rawUrl, normalizedTo, textBody);
      response = await fetch(targetUrl, {
        method,
        signal: controller.signal,
      });
    } else {
      response = await fetch(rawUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobile: normalizedTo,
          mobileNumber: normalizedTo,
          to: normalizedTo,
          message: textBody,
          content: textBody,
        }),
        signal: controller.signal,
      });
    }

    const responseText = await response.text().catch(() => '');
    if (!response.ok) {
      throw new Error(
        redactSecretsFromMessage(
          `WhatsApp gateway responded with HTTP ${response.status}${responseText ? `: ${responseText.slice(0, 120)}` : ''}`
        )
      );
    }

    return {
      ok: true,
      provider: 'personal_whatsapp_gateway',
      recipient: normalizedTo,
      messageId: '',
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('WhatsApp API request timed out after 15 seconds.');
    }
    throw new Error(redactSecretsFromMessage(err.message));
  } finally {
    clearTimeout(timeoutHandle);
  }
}
