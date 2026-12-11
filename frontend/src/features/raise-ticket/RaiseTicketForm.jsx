import { useState, useRef, useEffect } from 'react';
import {
  OPERATORS,
  DESCRIPTION_MAX_LENGTH,
  isTransactionCategory,
  getCategoryProviderType,
  CATEGORY_PROVIDERS,
  INITIAL_FORM_VALUES,
} from './fieldConfig.js';
import { useMasterCategories } from '../masters/useMasterCategories.js';
import SearchableProviderSelect from './SearchableProviderSelect.jsx';
import { submitRaiseTicket } from './raiseTicketApi.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import '../../styles/raise-ticket.css';

/**
 * Reusable Raise Ticket Form component for Clients.
 * Standalone public form without user/retailer distinction.
 *
 * @param {object} props
 * @param {Function} [props.onSuccess] - Optional callback invoked with the created ticket data.
 * @param {boolean} [props.showHeader=true] - Whether to render the brand header and title inside the card.
 */
export default function RaiseTicketForm({ onSuccess, showHeader = true }) {
  const { categories: masterCategories, loadedFromApi: categoriesLoaded } = useMasterCategories();
  const [formData, setFormData] = useState({ ...INITIAL_FORM_VALUES });
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState(null);
  const [copiedField, setCopiedField] = useState('');

  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!categoriesLoaded || !formData.category) {
      return;
    }
    const exists = masterCategories.some(
      (c) => c.name.toLowerCase() === String(formData.category || '').trim().toLowerCase()
    );
    if (!exists) {
      setFormData((prev) => ({
        ...prev,
        category: '',
        provider: '',
        customProvider: '',
        operator: '',
      }));
    }
  }, [categoriesLoaded, masterCategories, formData.category]);

  const selectedCategoryObj = masterCategories.find(
    (c) => c.name.toLowerCase() === String(formData.category || '').trim().toLowerCase()
  );

  // Check if current category requires transaction fields
  const showTxnFields = selectedCategoryObj
    ? Boolean(selectedCategoryObj.isTransaction)
    : isTransactionCategory(formData.category);

  // Check if current category requires a category-dependent searchable provider dropdown
  const providerType = selectedCategoryObj
    ? selectedCategoryObj.providerType || getCategoryProviderType(formData.category)
    : getCategoryProviderType(formData.category);
  const providerConfig = providerType ? CATEGORY_PROVIDERS[providerType] : null;

  // Category change handler: resets provider and customProvider (Req #6)
  function handleCategoryChange(e) {
    const newCategory = e.target.value;

    setFormData((prev) => ({
      ...prev,
      category: newCategory,
      provider: '',
      customProvider: '',
      operator: '',
    }));

    // Clear specific field errors for category, provider, customProvider, and operator
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.category;
      delete next.provider;
      delete next.customProvider;
      delete next.operator;
      return next;
    });

    if (generalError) {
      setGeneralError('');
    }
  }

  // Searchable provider selection handler
  function handleProviderChange(selectedVal) {
    setFormData((prev) => ({
      ...prev,
      provider: selectedVal,
      operator: selectedVal !== 'Other' ? selectedVal : (prev.customProvider || ''),
      customProvider: selectedVal === 'Other' ? prev.customProvider : '',
    }));

    if (fieldErrors.provider) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.provider;
        return next;
      });
    }

    if (selectedVal !== 'Other' && fieldErrors.customProvider) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.customProvider;
        return next;
      });
    }
  }

  // Custom provider text change handler (when "Other" is selected)
  function handleCustomProviderChange(e) {
    const val = e.target.value;
    setFormData((prev) => ({
      ...prev,
      customProvider: val,
      operator: val.trim() || 'Other',
    }));

    if (fieldErrors.customProvider) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.customProvider;
        return next;
      });
    }
  }

  // Field change handler
  function handleChange(e) {
    const { name } = e.target;
    let value = e.target.value;
    if (name === 'mobileNumber') {
      value = value.replace(/\D/g, '').slice(0, 10);
    }

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    // Clear specific field error when user starts typing
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }

    if (generalError) {
      setGeneralError('');
    }
  }

  // Description input handler enforcing max character limit
  function handleDescriptionChange(e) {
    const val = e.target.value;
    if (val.length <= DESCRIPTION_MAX_LENGTH) {
      setFormData((prev) => ({ ...prev, description: val }));
      if (fieldErrors.description) {
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next.description;
          return next;
        });
      }
    }
  }

  // Screenshot upload handler
  function handleScreenshotChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setFieldErrors((prev) => ({
        ...prev,
        screenshot: 'Only image files (PNG, JPG, JPEG, WEBP) are allowed.',
      }));
      return;
    }

    // Validate size (max 5MB)
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setFieldErrors((prev) => ({
        ...prev,
        screenshot: 'Image file size must be less than 5MB.',
      }));
      return;
    }

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setFormData((prev) => ({
        ...prev,
        screenshot: uploadEvent.target.result,
        screenshotName: file.name,
        screenshotSize: (file.size / 1024).toFixed(1) + ' KB',
      }));
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.screenshot;
        return next;
      });
    };
    reader.onerror = () => {
      setFieldErrors((prev) => ({
        ...prev,
        screenshot: 'Failed to read image file. Please try another.',
      }));
    };
    reader.readAsDataURL(file);
  }

  // Remove screenshot
  function handleRemoveScreenshot() {
    setFormData((prev) => ({
      ...prev,
      screenshot: null,
      screenshotName: null,
      screenshotSize: null,
    }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  // Client-side validation before hitting API
  function validateForm() {
    const errors = {};
    const trimmedName = (formData.name || '').trim();
    const trimmedSubject = (formData.subject || '').trim();
    const trimmedDesc = (formData.description || '').trim();

    if (!trimmedName || trimmedName.length < 2) {
      errors.name = 'Please enter your client or company name (minimum 2 characters).';
    } else if (trimmedName.length > 100) {
      errors.name = 'Client name cannot exceed 100 characters.';
    }

    const cleanMobile = formData.mobileNumber.replace(/\D/g, '');
    if (!cleanMobile) {
      errors.mobileNumber = 'Client mobile number is required.';
    } else if (cleanMobile.length !== 10 || !/^[6-9]/.test(cleanMobile)) {
      errors.mobileNumber = 'Enter a valid 10-digit mobile number (e.g. 9876543210).';
    }

    const trimmedEmail = (formData.email || '').trim();
    if (!trimmedEmail) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!formData.category) {
      errors.category = 'Please select a category.';
    } else if (formData.category.trim().length > 75) {
      errors.category = 'Category cannot exceed 75 characters.';
    }

    if (!trimmedSubject || trimmedSubject.length < 3) {
      errors.subject = 'Subject is required (minimum 3 characters).';
    } else if (trimmedSubject.length > 150) {
      errors.subject = 'Subject cannot exceed 150 characters.';
    }

    if (!trimmedDesc || trimmedDesc.length < 5) {
      errors.description = 'Please provide a detailed description (minimum 5 characters).';
    } else if (trimmedDesc.length > DESCRIPTION_MAX_LENGTH) {
      errors.description = `Description cannot exceed ${DESCRIPTION_MAX_LENGTH} characters.`;
    }

    // Conditional transaction validation
    if (showTxnFields) {
      const cleanTxn = (formData.transactionId || '').trim();
      if (!cleanTxn) {
        errors.transactionId = 'Transaction ID / UTR is required for this category.';
      } else if (cleanTxn.length > 100) {
        errors.transactionId = 'Transaction ID cannot exceed 100 characters.';
      }

      const numAmt = Number(formData.amount);
      if (
        formData.amount === undefined ||
        formData.amount === null ||
        formData.amount === '' ||
        !Number.isFinite(numAmt) ||
        numAmt <= 0 ||
        numAmt > 100000000
      ) {
        errors.amount = 'Please enter a valid transaction amount greater than ₹0.';
      }
    }

    // Category-dependent searchable provider validation (Req #2, #4, #5)
    if (providerType) {
      if (!formData.provider || !formData.provider.trim()) {
        errors.provider = `Please select a ${providerConfig?.label?.toLowerCase() || 'provider'}.`;
      } else if (formData.provider === 'Other') {
        const cleanCustom = (formData.customProvider || '').trim();
        if (!cleanCustom) {
          errors.customProvider = 'Please enter your provider / board name.';
        } else if (cleanCustom.length < 2 || cleanCustom.length > 150) {
          errors.customProvider = 'Provider name must be between 2 and 150 characters.';
        }
      }
    } else if (showTxnFields) {
      if (!formData.operator) {
        errors.operator = 'Please select operator/service.';
      }
    }

    return errors;
  }

  // Form submit handler
  async function handleSubmit(e) {
    e.preventDefault();
    setGeneralError('');

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setGeneralError('Please fix the highlighted errors before submitting.');
      return;
    }

    setLoading(true);
    setFieldErrors({});

    try {
      // Determine final provider name
      let finalProvider = null;
      if (providerType) {
        finalProvider =
          formData.provider === 'Other'
            ? formData.customProvider.trim()
            : formData.provider.trim();
      } else if (formData.operator) {
        finalProvider = formData.operator.trim();
      }

      // Prepare payload (strictly for clients)
      // Save providerName and operator consistently (Req #7, #10, #11)
      const payload = {
        name: formData.name.trim(),
        mobileNumber: formData.mobileNumber.replace(/\D/g, ''),
        email: (formData.email || '').trim(),
        userType: 'client',
        category: formData.category,
        subject: formData.subject.trim(),
        description: formData.description.trim(),
        screenshot: formData.screenshot || null,
        providerName: finalProvider || null,
        operator: finalProvider || null,
      };

      if (showTxnFields) {
        payload.transactionId = formData.transactionId.trim();
        payload.amount = Number(formData.amount);
      }

      const response = await submitRaiseTicket(payload);
      const secretCode = response.secretCode || response.trackingCode || '';
      const trackingPath =
        response.trackingPath || (secretCode ? `/track-ticket/${secretCode}` : '');
      const trackingUrl =
        trackingPath && typeof window !== 'undefined'
          ? `${window.location.origin}${trackingPath}`
          : response.trackingUrl || '';

      const ticketResult = {
        ticketId: response.ticketId,
        ...response.ticket,
        ...formData,
        providerName: finalProvider,
        operator: finalProvider,
        secretCode,
        trackingPath,
        trackingUrl,
        trackingExpiresAt: response.trackingExpiresAt || '',
        deliveryStatus: response.deliveryStatus || null,
      };

      setSubmittedTicket(ticketResult);

      try {
        window.dispatchEvent(
          new CustomEvent('tickets-updated', { detail: response.ticket || ticketResult })
        );
        localStorage.setItem('tickets_last_sync', String(Date.now()));
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('ri_desk_tickets_sync');
          ch.postMessage({ updatedAt: Date.now() });
          ch.close();
        }
      } catch (e) {}

      if (typeof onSuccess === 'function') {
        onSuccess(ticketResult);
      }
    } catch (err) {
      console.error('Raise Ticket Error:', err);
      if (err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setGeneralError(err.message || 'Failed to submit ticket. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleCopyValue(fieldKey, text) {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldKey);
    setTimeout(() => {
      setCopiedField((prev) => (prev === fieldKey ? '' : prev));
    }, 2000);
  }

  function handleDownloadTrackingInfo() {
    if (!submittedTicket?.ticketId) return;
    const lines = [
      `Ticket ID: #${submittedTicket.ticketId}`,
      `Subject: ${submittedTicket.subject || ''}`,
      `Client: ${submittedTicket.name || ''}`,
      `Mobile: ${submittedTicket.mobileNumber || ''}`,
      submittedTicket.email ? `Email: ${submittedTicket.email}` : '',
      submittedTicket.secretCode ? `Secret Code (48-char): ${submittedTicket.secretCode}` : '',
      submittedTicket.trackingUrl ? `Tracking URL: ${submittedTicket.trackingUrl}` : '',
      submittedTicket.trackingExpiresAt ? `Valid Until: ${submittedTicket.trackingExpiresAt}` : '',
    ].filter(Boolean);
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${submittedTicket.ticketId}-tracking.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Reset form to raise another ticket
  function handleReset() {
    setFormData({
      ...INITIAL_FORM_VALUES,
    });
    setFieldErrors({});
    setGeneralError('');
    setSubmittedTicket(null);
    setCopiedField('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  // ─────────────────────────────────────────────────────────────
  // SUCCESS SCREEN
  // ─────────────────────────────────────────────────────────────
  if (submittedTicket) {
    const isTxn = isTransactionCategory(submittedTicket.category);
    const formattedExpiry = submittedTicket.trackingExpiresAt
      ? new Date(submittedTicket.trackingExpiresAt).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '';

    return (
      <div className="rt-success-card">
        <div className="rt-success-icon-wrap" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>

        <h2 className="rt-success-title">Ticket Raised Successfully!</h2>
        <p className="rt-success-sub">
          Your support ticket has been registered in our system. Save your 48-character secret code or tracking URL below to view updates and add comments without logging in.
        </p>

        <div className="rt-ticket-id-badge-wrap">
          <span className="rt-ticket-id-label">Ticket ID:</span>
          <span className="rt-ticket-id-val">#{submittedTicket.ticketId}</span>
          <button
            type="button"
            className="rt-copy-btn"
            onClick={() => handleCopyValue('ticketId', submittedTicket.ticketId)}
            title="Copy Ticket ID"
          >
            {copiedField === 'ticketId' ? (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                Copied!
              </>
            ) : (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                </svg>
                Copy
              </>
            )}
          </button>
        </div>

        {submittedTicket.secretCode && (
          <div className="rt-tracking-access-box">
            <div className="rt-tracking-access-header">
              <span>Private Tracking Access</span>
              {formattedExpiry && (
                <span className="rt-tracking-expiry-tag">Valid until {formattedExpiry}</span>
              )}
            </div>

            {submittedTicket.deliveryStatus && (
              <div style={{ fontSize: '12px', color: '#334155', lineHeight: 1.45 }}>
                {submittedTicket.deliveryStatus.email?.status === 'sent' && (
                  <div style={{ color: '#047857', fontWeight: 600 }}>
                    ✓ Tracking URL sent via Email to {submittedTicket.email}
                  </div>
                )}
                {submittedTicket.deliveryStatus.whatsapp?.status === 'sent' && (
                  <div style={{ color: '#047857', fontWeight: 600 }}>
                    ✓ Tracking URL sent via WhatsApp to {submittedTicket.mobileNumber}
                  </div>
                )}
                {submittedTicket.deliveryStatus.email?.status === 'failed' && (
                  <div style={{ color: '#b45309', fontWeight: 600 }}>
                    Email delivery failed ({submittedTicket.deliveryStatus.email.error})
                  </div>
                )}
                {submittedTicket.deliveryStatus.whatsapp?.status === 'failed' && (
                  <div style={{ color: '#b45309', fontWeight: 600 }}>
                    WhatsApp delivery failed ({submittedTicket.deliveryStatus.whatsapp.error})
                  </div>
                )}
              </div>
            )}

            <div className="rt-tracking-item">
              <span className="rt-tracking-item-label">48-Character Secret Code</span>
              <div className="rt-tracking-code-row">
                <code className="rt-tracking-code-val">{submittedTicket.secretCode}</code>
                <button
                  type="button"
                  className="rt-copy-btn"
                  onClick={() => handleCopyValue('secretCode', submittedTicket.secretCode)}
                >
                  {copiedField === 'secretCode' ? 'Copied!' : 'Copy Code'}
                </button>
              </div>
            </div>

            {submittedTicket.trackingUrl && (
              <div className="rt-tracking-item">
                <span className="rt-tracking-item-label">Tracking URL</span>
                <div className="rt-tracking-code-row">
                  <a
                    href={submittedTicket.trackingPath || submittedTicket.trackingUrl}
                    className="rt-tracking-url-link"
                  >
                    {submittedTicket.trackingUrl}
                  </a>
                  <button
                    type="button"
                    className="rt-copy-btn"
                    onClick={() => handleCopyValue('trackingUrl', submittedTicket.trackingUrl)}
                  >
                    {copiedField === 'trackingUrl' ? 'Copied!' : 'Copy URL'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Summary Details */}
        <div className="rt-summary-box">
          <div className="rt-summary-row">
            <span className="rt-summary-label">Client Name</span>
            <span className="rt-summary-val">{submittedTicket.name}</span>
          </div>
          <div className="rt-summary-row">
            <span className="rt-summary-label">Client Mobile</span>
            <span className="rt-summary-val">{submittedTicket.mobileNumber}</span>
          </div>
          {submittedTicket.email && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Client Email</span>
              <span className="rt-summary-val">{submittedTicket.email}</span>
            </div>
          )}
          <div className="rt-summary-row">
            <span className="rt-summary-label">Category</span>
            <span className="rt-summary-val">{submittedTicket.category}</span>
          </div>
          <div className="rt-summary-row">
            <span className="rt-summary-label">Subject</span>
            <span className="rt-summary-val">{submittedTicket.subject}</span>
          </div>

          {isTxn && submittedTicket.transactionId && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Transaction ID / UTR</span>
              <span className="rt-summary-val">{submittedTicket.transactionId}</span>
            </div>
          )}

          {isTxn && submittedTicket.amount && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Amount</span>
              <span className="rt-summary-val">₹{Number(submittedTicket.amount).toLocaleString('en-IN')}</span>
            </div>
          )}

          {(submittedTicket.providerName || submittedTicket.operator) && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Provider / Operator</span>
              <span className="rt-summary-val">{submittedTicket.providerName || submittedTicket.operator}</span>
            </div>
          )}

          <div className="rt-summary-row">
            <span className="rt-summary-label">Default Priority</span>
            <span className="rt-summary-val" style={{ textTransform: 'capitalize', color: '#2563eb' }}>
              {submittedTicket.priority || 'Low'}
            </span>
          </div>

          <div className="rt-summary-row">
            <span className="rt-summary-label">Initial Status</span>
            <span className="rt-summary-val" style={{ textTransform: 'capitalize', color: '#16a34a' }}>
              {submittedTicket.status || 'Open'}
            </span>
          </div>
        </div>

        <div className="rt-success-actions">
          {submittedTicket.trackingPath && (
            <a href={submittedTicket.trackingPath} className="rt-btn-primary">
              Track Ticket &amp; Comments
            </a>
          )}
          {submittedTicket.secretCode && (
            <button
              type="button"
              className="rt-btn-secondary"
              onClick={handleDownloadTrackingInfo}
            >
              Download Details (.txt)
            </button>
          )}
          <button
            type="button"
            className="rt-btn-secondary"
            onClick={handleReset}
          >
            Raise Another Ticket
          </button>
          <a href="/login" className="rt-btn-secondary">
            Go to Login
          </a>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // FORM VIEW
  // ─────────────────────────────────────────────────────────────
  return (
    <div className="rt-form-container">
      {showHeader && (
        <div className="rt-header">
          <img
            src="/rambhiya-logo.png"
            alt="Rambhiya Infotech Logo"
            className="rt-brand-logo"
            onError={(e) => {
              // Fallback to /img.jpg if rambhiya-logo.png fails
              e.currentTarget.src = '/img.jpg';
            }}
          />
          <h1 className="rt-title">Raise Support Ticket</h1>
          <p className="rt-subtitle">
            Need help? Fill in your details below and our technical support team will assist you.
          </p>
        </div>
      )}

      {generalError && (
        <div className="rt-alert rt-alert-error" role="alert">
          <div className="rt-alert-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <div>{generalError}</div>
        </div>
      )}

      <form className="rt-form" onSubmit={handleSubmit} onKeyDown={handleFormEnterKeyDown} noValidate>
        {/* Client Name and Mobile Number */}
        <div className="rt-form-grid">
          <div className="rt-field">
            <label className="rt-label" htmlFor="rt-name">
              <span>Client Name <span className="rt-req">*</span></span>
            </label>
            <input
              id="rt-name"
              name="name"
              type="text"
              className={`rt-input ${fieldErrors.name ? 'rt-input-error' : ''}`}
              placeholder="e.g. Acme Infotech / Rahul Sharma"
              value={formData.name}
              onChange={handleChange}
              disabled={loading}
              autoComplete="name"
            />
            {fieldErrors.name && (
              <span className="rt-field-err-text">{fieldErrors.name}</span>
            )}
          </div>

          <div className="rt-field">
            <label className="rt-label" htmlFor="rt-mobile">
              <span>Client Mobile Number <span className="rt-req">*</span></span>
            </label>
            <input
              id="rt-mobile"
              name="mobileNumber"
              type="tel"
              maxLength={10}
              className={`rt-input ${fieldErrors.mobileNumber ? 'rt-input-error' : ''}`}
              placeholder="10-digit mobile number"
              value={formData.mobileNumber}
              onChange={handleChange}
              disabled={loading}
              autoComplete="tel"
            />
            {fieldErrors.mobileNumber && (
              <span className="rt-field-err-text">{fieldErrors.mobileNumber}</span>
            )}
          </div>
        </div>

        {/* Client Email Address */}
        <div className="rt-field">
          <label className="rt-label" htmlFor="rt-email">
            <span>Email Address <span className="rt-req">*</span></span>
          </label>
          <input
            id="rt-email"
            name="email"
            type="email"
            maxLength={150}
            className={`rt-input ${fieldErrors.email ? 'rt-input-error' : ''}`}
            placeholder="e.g. client@company.com (to receive tracking URL via email)"
            value={formData.email}
            onChange={handleChange}
            disabled={loading}
            required
            autoComplete="email"
          />
          {fieldErrors.email && (
            <span className="rt-field-err-text">{fieldErrors.email}</span>
          )}
        </div>

        {/* Issue Category */}
        <div className="rt-field">
          <label className="rt-label" htmlFor="rt-category">
            <span>Issue Category <span className="rt-req">*</span></span>
          </label>
          <select
            id="rt-category"
            name="category"
            className={`rt-select ${fieldErrors.category ? 'rt-input-error' : ''}`}
            value={formData.category}
            onChange={handleCategoryChange}
            disabled={loading || masterCategories.length === 0}
          >
            <option value="" disabled hidden>All Categories</option>
            {masterCategories.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name}
              </option>
            ))}
          </select>
          {fieldErrors.category && (
            <span className="rt-field-err-text">{fieldErrors.category}</span>
          )}
        </div>

        {/* Conditional Transaction Details Box */}
        {showTxnFields && (
          <div className="rt-txn-box">
            <div className="rt-txn-box-header">
              <svg className="rt-txn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <rect width="20" height="14" x="2" y="5" rx="2" />
                <line x1="2" x2="22" y1="10" y2="10" />
              </svg>
              <span>Transaction & Payment Details</span>
            </div>

            <div className="rt-form-grid">
              <div className="rt-field">
                <label className="rt-label" htmlFor="rt-transactionId">
                  <span>Txn ID / UTR <span className="rt-req">*</span></span>
                </label>
                <input
                  id="rt-transactionId"
                  name="transactionId"
                  type="text"
                  className={`rt-input ${fieldErrors.transactionId ? 'rt-input-error' : ''}`}
                  placeholder="e.g. TXN9876543210"
                  value={formData.transactionId}
                  onChange={handleChange}
                  disabled={loading}
                />
                {fieldErrors.transactionId && (
                  <span className="rt-field-err-text">{fieldErrors.transactionId}</span>
                )}
              </div>

              <div className="rt-field">
                <label className="rt-label" htmlFor="rt-amount">
                  <span>Amount (₹) <span className="rt-req">*</span></span>
                </label>
                <input
                  id="rt-amount"
                  name="amount"
                  type="number"
                  min="1"
                  step="0.01"
                  className={`rt-input ${fieldErrors.amount ? 'rt-input-error' : ''}`}
                  placeholder="e.g. 500"
                  value={formData.amount}
                  onChange={handleChange}
                  disabled={loading}
                />
                {fieldErrors.amount && (
                  <span className="rt-field-err-text">{fieldErrors.amount}</span>
                )}
              </div>

              {providerType ? (
                <>
                  <div className="rt-field rt-field-full">
                    <SearchableProviderSelect
                      id="rt-provider"
                      label={providerConfig.label}
                      placeholder={providerConfig.searchPlaceholder}
                      options={providerConfig.options}
                      value={formData.provider}
                      onChange={handleProviderChange}
                      error={fieldErrors.provider}
                      disabled={loading}
                      required={true}
                    />
                  </div>

                  {formData.provider === 'Other' && (
                    <div className="rt-field rt-field-full rt-custom-provider-field">
                      <label className="rt-label" htmlFor="rt-custom-provider">
                        <span>Specify Provider / Board Name <span className="rt-req">*</span></span>
                      </label>
                      <input
                        id="rt-custom-provider"
                        name="customProvider"
                        type="text"
                        className={`rt-input ${fieldErrors.customProvider ? 'rt-input-error' : ''}`}
                        placeholder={`Enter your ${providerConfig.label.toLowerCase()} name...`}
                        value={formData.customProvider}
                        onChange={handleCustomProviderChange}
                        disabled={loading}
                        autoFocus
                      />
                      {fieldErrors.customProvider && (
                        <span className="rt-field-err-text">{fieldErrors.customProvider}</span>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="rt-field rt-field-full">
                  <label className="rt-label" htmlFor="rt-operator">
                    <span>Operator / Gateway <span className="rt-req">*</span></span>
                  </label>
                  <select
                    id="rt-operator"
                    name="operator"
                    className={`rt-select ${fieldErrors.operator ? 'rt-input-error' : ''}`}
                    value={formData.operator}
                    onChange={handleChange}
                    disabled={loading}
                  >
                    <option value="" disabled hidden>All Operators / Gateways</option>
                    {OPERATORS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.operator && (
                    <span className="rt-field-err-text">{fieldErrors.operator}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Subject */}
        <div className="rt-field">
          <label className="rt-label" htmlFor="rt-subject">
            <span>Subject <span className="rt-req">*</span></span>
          </label>
          <input
            id="rt-subject"
            name="subject"
            type="text"
            className={`rt-input ${fieldErrors.subject ? 'rt-input-error' : ''}`}
            placeholder="Brief summary of your query"
            value={formData.subject}
            onChange={handleChange}
            disabled={loading}
          />
          {fieldErrors.subject && (
            <span className="rt-field-err-text">{fieldErrors.subject}</span>
          )}
        </div>

        {/* Description with 250 character limit and no resize drager */}
        <div className="rt-field">
          <div className="rt-label">
            <span>Description <span className="rt-req">*</span></span>
            <span
              className={`rt-char-count ${
                formData.description.length >= DESCRIPTION_MAX_LENGTH
                  ? 'rt-limit-max'
                  : formData.description.length >= DESCRIPTION_MAX_LENGTH - 30
                  ? 'rt-limit-near'
                  : ''
              }`}
            >
              {formData.description.length} / {DESCRIPTION_MAX_LENGTH}
            </span>
          </div>
          <textarea
            id="rt-description"
            name="description"
            className={`rt-textarea ${fieldErrors.description ? 'rt-input-error' : ''}`}
            placeholder="Please explain your issue clearly (max 250 characters)..."
            value={formData.description}
            onChange={handleDescriptionChange}
            maxLength={DESCRIPTION_MAX_LENGTH}
            disabled={loading}
            rows={3}
            style={{ resize: 'none' }}
          />
          {fieldErrors.description && (
            <span className="rt-field-err-text">{fieldErrors.description}</span>
          )}
        </div>

        {/* Screenshot Upload (Optional) */}
        <div className="rt-field">
          <label className="rt-label">
            <span>Attach Screenshot (Optional)</span>
            <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 'normal' }}>Max 5MB</span>
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleScreenshotChange}
            disabled={loading}
          />

          {!formData.screenshot ? (
            <div className="rt-file-wrap">
              <button
                type="button"
                className="rt-file-custom-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Choose Screenshot
              </button>
              <span className="rt-file-hint">JPG, PNG, WEBP up to 5MB</span>
            </div>
          ) : (
            <div className="rt-preview-container">
              <img
                src={formData.screenshot}
                alt="Upload preview"
                className="rt-preview-thumb"
              />
              <div className="rt-preview-info">
                <div className="rt-preview-name">{formData.screenshotName || 'Screenshot attached'}</div>
                <div className="rt-preview-size">{formData.screenshotSize || ''}</div>
              </div>
              <button
                type="button"
                className="rt-preview-remove"
                onClick={handleRemoveScreenshot}
                disabled={loading}
                title="Remove attachment"
              >
                Remove
              </button>
            </div>
          )}

          {fieldErrors.screenshot && (
            <span className="rt-field-err-text">{fieldErrors.screenshot}</span>
          )}
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          className="rt-submit-btn"
          disabled={loading}
        >
          {loading ? (
            <>
              <span className="rt-spinner" aria-hidden="true" />
              <span>Submitting Ticket...</span>
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
              <span>Submit Support Ticket</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
