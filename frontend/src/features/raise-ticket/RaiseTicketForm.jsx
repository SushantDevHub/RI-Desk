import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  CATEGORY_PROVIDERS,
  DESCRIPTION_MAX_LENGTH,
  getCategoryProviderType,
  isTransactionCategory,
  INITIAL_FORM_VALUES,
  OPERATORS,
} from './fieldConfig.js';
import { useMasterCategories } from '../masters/useMasterCategories.js';
import SearchableProviderSelect from './SearchableProviderSelect.jsx';
import { submitRaiseTicket } from './raiseTicketApi.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import '../../styles/raise-ticket.css';

const CLIENT_CODE_REGEX = /^[a-zA-Z0-9._\-\/ #():&]{1,64}$/;

/**
 * Simplified public Raise Support Ticket Form.
 * Collects Client Code, Category (from Category Master), optional category Provider/Operator,
 * and Description. Client details, default priority (medium), and default status (open) are
 * resolved automatically on the server.
 */
export default function RaiseTicketForm({
  onSuccess,
  onTrackTicket,
  initialClient = null,
  showHeader = true,
  embedded = false,
}) {
  const {
    categories: masterCategories,
    loadedFromApi: categoriesLoaded,
    loadError: categoryLoadError,
  } = useMasterCategories();

  const [formData, setFormData] = useState(() => ({
    ...INITIAL_FORM_VALUES,
    clientCode: String(initialClient?.clientCode || '').toUpperCase(),
  }));
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedTicket, setSubmittedTicket] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const formRef = useRef(null);

  useEffect(() => {
    if (!initialClient?.clientCode) return;
    setFormData((prev) => ({
      ...prev,
      clientCode: prev.clientCode || String(initialClient.clientCode).toUpperCase(),
    }));
  }, [initialClient]);

  useEffect(() => {
    if (!categoriesLoaded || !formData.category) return;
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

  const showTxnFields = selectedCategoryObj
    ? Boolean(selectedCategoryObj.isTransaction)
    : isTransactionCategory(formData.category);
  const providerType = selectedCategoryObj
    ? selectedCategoryObj.providerType || getCategoryProviderType(formData.category)
    : getCategoryProviderType(formData.category);
  const providerConfig = CATEGORY_PROVIDERS[providerType] || null;

  function clearError(field) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (generalError) setGeneralError('');
  }

  function handleCategoryChange(e) {
    const newCategory = e.target.value;
    setFormData((prev) => ({
      ...prev,
      category: newCategory,
      provider: '',
      customProvider: '',
      operator: '',
    }));
    clearError('category');
  }

  function handleProviderChange(selectedValue) {
    setFormData((prev) => ({
      ...prev,
      provider: selectedValue,
      customProvider: selectedValue === 'Other' ? prev.customProvider : '',
      operator:
        selectedValue === 'Other'
          ? prev.customProvider.trim()
          : selectedValue,
    }));

    window.requestAnimationFrame(() => {
      const form = formRef.current;
      if (!form) return;
      const nextTarget =
        selectedValue === 'Other'
          ? form.querySelector('#rt-custom-provider')
          : form.querySelector('#rt-description');
      nextTarget?.focus();
    });
  }

  function handleCustomProviderChange(e) {
    const customProvider = e.target.value;
    setFormData((prev) => ({
      ...prev,
      customProvider,
      operator: customProvider.trim(),
    }));
  }

  function handleChange(e) {
    const { name, value } = e.target;
    const nextValue = name === 'clientCode' ? value.toUpperCase() : value;
    setFormData((prev) => ({ ...prev, [name]: nextValue }));
    clearError(name);
  }

  function handleDescriptionChange(e) {
    const val = e.target.value;
    if (val.length <= DESCRIPTION_MAX_LENGTH) {
      setFormData((prev) => ({ ...prev, description: val }));
      clearError('description');
    }
  }

  function handleFieldBlur(fieldName) {
    if (fieldName === 'clientCode') {
      const cleanCode = (formData.clientCode || '').trim();
      if (cleanCode && !CLIENT_CODE_REGEX.test(cleanCode)) {
        setFieldErrors((prev) => ({
          ...prev,
          clientCode: 'Please enter a valid Client Code.',
        }));
      }
    } else if (fieldName === 'description') {
      const cleanDesc = (formData.description || '').trim();
      if (cleanDesc && cleanDesc.length < 5) {
        setFieldErrors((prev) => ({
          ...prev,
          description: 'Description must be at least 5 characters.',
        }));
      }
    }
  }

  function handleRaiseFormKeyDown(event) {
    if (
      event.key === 'Enter' &&
      !event.defaultPrevented &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.target?.id === 'rt-category'
    ) {
      const providerTrigger = event.currentTarget?.querySelector('#rt-provider');
      if (providerTrigger && typeof providerTrigger.focus === 'function') {
        event.preventDefault();
        providerTrigger.focus();
        return;
      }
    }
    handleFormEnterKeyDown(event);
  }

  function validateForm() {
    const errors = {};
    const cleanCode = (formData.clientCode || '').trim();
    const cleanDesc = (formData.description || '').trim();

    if (!cleanCode) {
      errors.clientCode = 'Client Code is required.';
    } else if (!CLIENT_CODE_REGEX.test(cleanCode)) {
      errors.clientCode = 'Please enter a valid Client Code.';
    }

    if (!formData.category) {
      errors.category = 'Please select a category.';
    }

    if (!cleanDesc || cleanDesc.length < 5) {
      errors.description = 'Description must be at least 5 characters.';
    } else if (cleanDesc.length > DESCRIPTION_MAX_LENGTH) {
      errors.description = `Description cannot exceed ${DESCRIPTION_MAX_LENGTH} characters.`;
    }

    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setGeneralError('');

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setGeneralError('Please fix the highlighted errors before submitting.');
      const firstKey = Object.keys(validationErrors)[0];
      const fieldIdMap = {
        clientCode: '#rt-clientCode',
        category: '#rt-category',
        description: '#rt-description',
      };
      formRef.current?.querySelector(fieldIdMap[firstKey] || '')?.focus();
      return;
    }

    setLoading(true);
    setFieldErrors({});

    try {
      const finalProvider = providerConfig
        ? formData.provider === 'Other'
          ? formData.customProvider.trim() || 'Other'
          : formData.provider.trim()
        : formData.operator.trim();

      const payload = {
        clientCode: formData.clientCode.trim(),
        category: formData.category,
        description: formData.description.trim(),
        providerName: finalProvider || null,
        operator: finalProvider || null,
      };

      const response = await submitRaiseTicket(payload);
      const serverTicket = response.ticket || {};

      const ticketResult = {
        ticketId: response.ticketId || serverTicket.id,
        ...serverTicket,
        deliveryStatus: response.deliveryStatus || null,
      };

      setSubmittedTicket(ticketResult);

      try {
        window.dispatchEvent(
          new CustomEvent('tickets-updated', { detail: serverTicket || ticketResult })
        );
        localStorage.setItem('tickets_last_sync', String(Date.now()));
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('ri_desk_tickets_sync');
          ch.postMessage({ updatedAt: Date.now() });
          ch.close();
        }
      } catch {
        // Ignore storage / channel errors in private mode
      }

      if (typeof onSuccess === 'function') {
        onSuccess(ticketResult);
      }
    } catch (err) {
      if (err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
      setGeneralError(err.message || 'Failed to submit ticket. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleCopyTicketId(text) {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField('ticketId');
    setTimeout(() => {
      setCopiedField((prev) => (prev === 'ticketId' ? '' : prev));
    }, 2000);
  }

  function handleReset() {
    setFormData({
      ...INITIAL_FORM_VALUES,
      clientCode: String(initialClient?.clientCode || '').toUpperCase(),
    });
    setFieldErrors({});
    setGeneralError('');
    setSubmittedTicket(null);
    setCopiedField('');
  }

  if (submittedTicket) {
    const submittedProvider = submittedTicket.providerName || submittedTicket.operator;

    return (
      <div className="rt-success-card">
        <div className="rt-success-icon-wrap" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>

        <h2 className="rt-success-title">Ticket Raised Successfully!</h2>
        <p className="rt-success-sub">
          Your ticket has been registered. You can monitor live progress using Track Live Ticket.
        </p>

        <div className="rt-ticket-id-badge-wrap">
          <span className="rt-ticket-id-label">Ticket ID:</span>
          <span className="rt-ticket-id-val">#{submittedTicket.ticketId}</span>
          <button
            type="button"
            className="rt-copy-btn"
            onClick={() => handleCopyTicketId(submittedTicket.ticketId)}
            title="Copy Ticket ID"
          >
            {copiedField === 'ticketId' ? 'Copied!' : 'Copy'}
          </button>
        </div>

        <div className="rt-summary-box">
          {submittedTicket.clientCode && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Client Code</span>
              <span className="rt-summary-val">{submittedTicket.clientCode}</span>
            </div>
          )}
          {(submittedTicket.companyName || submittedTicket.client) && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Client</span>
              <span className="rt-summary-val">
                {submittedTicket.companyName || submittedTicket.client}
              </span>
            </div>
          )}
          <div className="rt-summary-row">
            <span className="rt-summary-label">Category</span>
            <span className="rt-summary-val">{submittedTicket.category}</span>
          </div>
          {submittedProvider && (
            <div className="rt-summary-row">
              <span className="rt-summary-label">Provider</span>
              <span className="rt-summary-val">{submittedProvider}</span>
            </div>
          )}
          <div className="rt-summary-row">
            <span className="rt-summary-label">Priority</span>
            <span className="rt-summary-val" style={{ textTransform: 'capitalize', color: '#d97706' }}>
              {submittedTicket.priority || 'Medium'}
            </span>
          </div>
          <div className="rt-summary-row">
            <span className="rt-summary-label">Status</span>
            <span className="rt-summary-val" style={{ textTransform: 'capitalize', color: '#16a34a' }}>
              {submittedTicket.status || 'Open'}
            </span>
          </div>
        </div>

        <div className="rt-success-actions">
          {typeof onTrackTicket === 'function' ? (
            <button
              type="button"
              className="rt-btn-primary"
              onClick={() => onTrackTicket(submittedTicket)}
            >
              Track Live Ticket
            </button>
          ) : (
            <Link to="/support?tab=track" className="rt-btn-primary">
              Track Live Ticket
            </Link>
          )}
          <button
            type="button"
            className="rt-btn-secondary"
            onClick={handleReset}
          >
            Raise Another Ticket
          </button>
          {!embedded && (
            <Link to="/login" className="rt-btn-secondary">
              Go to Login
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rt-form-container">
      {showHeader && (
        <div className="rt-header">
          <img
            src="/rambhiya-logo.png"
            alt="Rambhiya Infotech Logo"
            className="rt-brand-logo"
            onError={(e) => {
              e.currentTarget.src = '/img.jpg';
            }}
          />
          <h1 className="rt-title">Raise Support Ticket</h1>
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

      <form ref={formRef} className="rt-form" onSubmit={handleSubmit} onKeyDown={handleRaiseFormKeyDown} noValidate>
        {/* 1. Client Code */}
        <div className="rt-field">
          <label className="rt-label" htmlFor="rt-clientCode">
            <span>Client Code <span className="rt-req">*</span></span>
          </label>
          <input
            id="rt-clientCode"
            name="clientCode"
            type="text"
            maxLength={64}
            className={`rt-input ${fieldErrors.clientCode ? 'rt-input-error' : ''}`}
            placeholder="e.g. CL284"
            value={formData.clientCode}
            onChange={handleChange}
            onBlur={() => handleFieldBlur('clientCode')}
            disabled={loading}
            required
            autoComplete="off"
            autoCapitalize="characters"
            autoFocus
          />
          {fieldErrors.clientCode && (
            <span className="rt-field-err-text">{fieldErrors.clientCode}</span>
          )}
        </div>

        {/* 2. Category */}
        <div className="rt-field">
          <label className="rt-label" htmlFor="rt-category">
            <span>Category <span className="rt-req">*</span></span>
          </label>
          <RoundedSelect
            id="rt-category"
            name="category"
            className={`rt-select ${fieldErrors.category ? 'rt-input-error' : ''}`}
            value={formData.category}
            onChange={handleCategoryChange}
            disabled={loading || masterCategories.length === 0}
            required
          >
            <option value="" disabled hidden>Select category</option>
            {masterCategories.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name}
              </option>
            ))}
          </RoundedSelect>
          {fieldErrors.category && (
            <span className="rt-field-err-text">{fieldErrors.category}</span>
          )}
          {categoryLoadError && (
            <span className="rt-field-err-text" role="alert">
              {categoryLoadError}
            </span>
          )}
          {categoriesLoaded && !categoryLoadError && masterCategories.length === 0 && (
            <span className="rt-category-empty-message" role="status">
              No active categories are configured. Please contact an administrator.
            </span>
          )}
        </div>

        {/* Provider / Operator (shown dynamically when category has providers) */}
        {providerConfig && (
          <>
            <SearchableProviderSelect
              id="rt-provider"
              label={`${providerConfig.label} (Optional)`}
              placeholder={providerConfig.searchPlaceholder}
              options={providerConfig.options}
              value={formData.provider}
              onChange={handleProviderChange}
              disabled={loading}
              required={false}
            />

            {formData.provider === 'Other' && (
              <div className="rt-field rt-custom-provider-field">
                <label className="rt-label" htmlFor="rt-custom-provider">
                  Specify provider / board name (Optional)
                </label>
                <input
                  id="rt-custom-provider"
                  name="customProvider"
                  type="text"
                  className="rt-input"
                  placeholder={`Enter ${providerConfig.label.toLowerCase()} name`}
                  value={formData.customProvider}
                  onChange={handleCustomProviderChange}
                  disabled={loading}
                />
              </div>
            )}
          </>
        )}

        {!providerConfig && showTxnFields && (
          <div className="rt-field">
            <label className="rt-label" htmlFor="rt-operator">
              Operator / Gateway (Optional)
            </label>
            <RoundedSelect
              id="rt-operator"
              name="operator"
              className="rt-select"
              value={formData.operator}
              onChange={handleChange}
              disabled={loading}
            >
              <option value="">Select operator / gateway</option>
              {OPERATORS.map((operator) => (
                <option key={operator} value={operator}>
                  {operator}
                </option>
              ))}
            </RoundedSelect>
          </div>
        )}

        {/* 3. Description */}
        <div className="rt-field">
          <div className="rt-label">
            <label htmlFor="rt-description">
              <span>Description <span className="rt-req">*</span></span>
            </label>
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
            placeholder="Describe your issue (5–250 characters)..."
            value={formData.description}
            onChange={handleDescriptionChange}
            onBlur={() => handleFieldBlur('description')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit?.();
              }
            }}
            maxLength={DESCRIPTION_MAX_LENGTH}
            disabled={loading}
            rows={4}
            required
            style={{ resize: 'vertical' }}
          />
          {fieldErrors.description && (
            <span className="rt-field-err-text">{fieldErrors.description}</span>
          )}
        </div>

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
