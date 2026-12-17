/**
 * Validation rules for the simplified public Raise Support Ticket endpoint.
 * Accepts ONLY: clientCode, category, description.
 */

export const CLIENT_CODE_REGEX = /^[a-zA-Z0-9._\-\/ #():&]{1,64}$/;
export const DESCRIPTION_MIN_LENGTH = 5;
export const DESCRIPTION_MAX_LENGTH = 250;

export function normalizeTicketClientCode(value = '') {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u00A0/g, ' ').trim().replace(/\s+/g, ' ');
}

export function findActiveCategoryByName(categories, requestedName = '') {
  const normalizedName = String(requestedName || '').trim().toLowerCase();
  if (!normalizedName || !Array.isArray(categories)) return null;

  return (
    categories.find(
      (category) =>
        category?.status === 'active' &&
        String(category.name || '').trim().toLowerCase() === normalizedName
    ) || null
  );
}

export const SAFE_SCREENSHOT_DATA_URL_REGEX =
  /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeScreenshotDataUrl(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length <= 7 * 1024 * 1024 && SAFE_SCREENSHOT_DATA_URL_REGEX.test(trimmed);
}

/**
 * Validates the simplified public Raise Support Ticket payload:
 * - clientCode (required)
 * - category (required, verified against active Category Master)
 * - description (required, 5..250 chars)
 *
 * @param {object} body
 * @param {object|null} categoryMaster
 * @returns {{ isValid: boolean, errors: Record<string, string>, data: object }}
 */
export function validateRaiseTicket(body = {}, categoryMaster = null) {
  const errors = {};
  const safeBody = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const rawCode =
    typeof safeBody.clientCode === 'string'
      ? safeBody.clientCode
      : typeof safeBody.code === 'string'
      ? safeBody.code
      : '';
  const clientCode = normalizeTicketClientCode(rawCode);

  const rawCategory = typeof safeBody.category === 'string' ? safeBody.category.trim() : '';
  const category = categoryMaster?.name || rawCategory;
  const description = typeof safeBody.description === 'string' ? safeBody.description.trim() : '';
  const rawProvider =
    typeof safeBody.providerName === 'string' && safeBody.providerName.trim()
      ? safeBody.providerName.trim().slice(0, 150)
      : typeof safeBody.operator === 'string' && safeBody.operator.trim()
      ? safeBody.operator.trim().slice(0, 150)
      : '';
  const providerName = rawProvider || null;
  const operator = rawProvider || null;

  if (!clientCode) {
    errors.clientCode = 'Client Code is required.';
  } else if (!CLIENT_CODE_REGEX.test(clientCode)) {
    errors.clientCode = 'Please enter a valid Client Code.';
  }

  if (!category) {
    errors.category = 'Please select a category.';
  } else if (!categoryMaster) {
    errors.category = 'Please select an active category from Category Master.';
  } else if (category.length > 75) {
    errors.category = 'Category cannot exceed 75 characters.';
  }

  if (!description) {
    errors.description = 'Description is required.';
  } else if (description.length < DESCRIPTION_MIN_LENGTH) {
    errors.description = `Description must be at least ${DESCRIPTION_MIN_LENGTH} characters.`;
  } else if (description.length > DESCRIPTION_MAX_LENGTH) {
    errors.description = `Description cannot exceed ${DESCRIPTION_MAX_LENGTH} characters.`;
  }

  const subject =
    (description ? description.slice(0, 60) : '') ||
    (category ? `${category} Request` : 'Support Request');

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    data: {
      clientCode,
      userType: 'client',
      category,
      subject,
      description,
      providerName,
      operator,
      priority: 'medium',
      status: 'open',
    },
  };
}
