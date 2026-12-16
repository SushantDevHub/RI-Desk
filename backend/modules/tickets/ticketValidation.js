/**
 * Validation rules for the Public/Standalone Raise Ticket module.
 */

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
 * Validates the payload for raising a new ticket.
 *
 * @param {object} body - Request body
 * @returns {{ isValid: boolean, errors: Record<string, string>, data: object }}
 */
export function validateRaiseTicket(body = {}, categoryMaster = null) {
  const errors = {};
  const safeBody = body && typeof body === 'object' ? body : {};

  const companyName = typeof safeBody.companyName === 'string' ? safeBody.companyName.trim() : '';
  const name = typeof safeBody.name === 'string' ? safeBody.name.trim() : '';
  const mobileNumber = typeof safeBody.mobileNumber === 'string'
    ? safeBody.mobileNumber.replace(/\D/g, '')
    : typeof safeBody.mobileNumber === 'number'
    ? String(safeBody.mobileNumber)
    : '';

  // Tickets are exclusively for Clients (no retailer, no generic users)
  const userType = 'client';

  const category =
    categoryMaster?.name ||
    (typeof safeBody.category === 'string' ? safeBody.category.trim() : '');
  const subject = typeof safeBody.subject === 'string' ? safeBody.subject.trim() : '';
  const description = typeof safeBody.description === 'string' ? safeBody.description.trim() : '';
  const email = typeof safeBody.email === 'string' ? safeBody.email.trim() : '';

  const transactionId = typeof safeBody.transactionId === 'string' ? safeBody.transactionId.trim().slice(0, 100) : '';
  const amount = safeBody.amount !== undefined && safeBody.amount !== null && String(safeBody.amount).trim() !== ''
    ? Number(String(safeBody.amount).replace(/[^0-9.]/g, ''))
    : null;
  const rawProvider =
    typeof safeBody.providerName === 'string' && safeBody.providerName.trim()
      ? safeBody.providerName.trim().slice(0, 150)
      : typeof safeBody.operator === 'string' && safeBody.operator.trim()
      ? safeBody.operator.trim().slice(0, 150)
      : '';
  const providerName = rawProvider || null;
  const operator = rawProvider || null;
  const screenshot = typeof safeBody.screenshot === 'string' && safeBody.screenshot.trim()
    ? safeBody.screenshot.trim()
    : null;

  // Company Name validation (optional on API; validated when provided)
  if (companyName && (companyName.length < 2 || companyName.length > 150)) {
    errors.companyName = 'Company name must be between 2 and 150 characters.';
  }

  // Client Name validation
  if (!name) {
    errors.name = 'Client name is required.';
  } else if (name.length < 2 || name.length > 100) {
    errors.name = 'Client name must be between 2 and 100 characters.';
  }

  // Client Mobile number validation (standard 10-digit Indian mobile number)
  if (!mobileNumber) {
    errors.mobileNumber = 'Client mobile number is required.';
  } else if (!/^[0-9]{10}$/.test(mobileNumber)) {
    errors.mobileNumber = 'Please enter a valid 10-digit mobile number.';
  }

  // Mandatory Email validation
  if (!email) {
    errors.email = 'Email address is required.';
  } else if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  // Category validation
  if (!category) {
    errors.category = 'Please select a category.';
  } else if (category.length > 75) {
    errors.category = 'Category cannot exceed 75 characters.';
  }

  // Subject validation (optional on public form; auto-derived from description/category if omitted)
  if (subject && (subject.length < 3 || subject.length > 150)) {
    errors.subject = 'Subject must be between 3 and 150 characters.';
  }
  const finalSubject =
    subject ||
    (description ? description.slice(0, 60) : '') ||
    (category ? `${category} Request` : 'Support Request');

  // Description validation (enforces 5-250 characters rule)
  if (!description) {
    errors.description = 'Description is required.';
  } else if (description.length < 5) {
    errors.description = 'Description must be at least 5 characters.';
  } else if (description.length > 250) {
    errors.description = 'Description cannot exceed 250 characters.';
  }

  // Conditional transaction fields validation
  const requiresTxn = Boolean(categoryMaster?.isTransaction);
  if (requiresTxn) {
    if (!transactionId) {
      errors.transactionId = 'Transaction ID / UTR is required for transaction issues.';
    }
    if (amount === null || isNaN(amount) || amount <= 0 || amount > 100000000) {
      errors.amount = 'Please enter a valid transaction amount greater than ₹0.';
    }
  } else if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 100000000)) {
    errors.amount = 'Please enter a valid transaction amount.';
  }

  // Screenshot validation (only safe image data URIs up to 5MB / ~7MB base64)
  if (screenshot) {
    if (screenshot.length > 7 * 1024 * 1024) {
      errors.screenshot = 'Screenshot file size exceeds 5MB limit.';
    } else if (!SAFE_SCREENSHOT_DATA_URL_REGEX.test(screenshot)) {
      errors.screenshot = 'Only PNG, JPG, JPEG, GIF, or WEBP image attachments are allowed.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    data: {
      companyName,
      name,
      mobileNumber,
      email: email || null,
      userType,
      category,
      subject: finalSubject,
      description,
      transactionId: transactionId || null,
      amount: amount && !isNaN(amount) ? amount : null,
      operator: operator || null,
      providerName: providerName || null,
      screenshot: screenshot || null,
    },
  };
}
