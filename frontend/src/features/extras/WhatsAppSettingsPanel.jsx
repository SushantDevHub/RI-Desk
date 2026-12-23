import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  getWhatsAppSettings,
  saveWhatsAppSettings,
  testWhatsAppSettings,
} from './extrasApi.js';
import { validateWhatsAppSettingsForm, firstErrorMessage } from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import {
  formatUpdatedTime,
  insertTokenAtCursor,
  useAutoDismissMessage,
} from './extrasUtils.js';
import { ExtrasAlertBanners, ExtrasSettingsBottomBar } from './ExtrasSharedControls.jsx';

const DEFAULT_FORM = {
  enabled: false,
  requestType: 'GET',
  apiUrl: '',
};

const KEYWORD_TOKENS = ['[MOBILE_NO]', '[CONTENT]'];

export default function WhatsAppSettingsPanel() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState(DEFAULT_FORM);
  const [updatedMeta, setUpdatedMeta] = useState({ updatedAt: '', updatedBy: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const apiUrlInputRef = useRef(null);

  const [testOpen, setTestOpen] = useState(false);
  const [testMobile, setTestMobile] = useState('');
  const [testMessage, setTestMessage] = useState(
    'Test WhatsApp notification from RI-Desk. Your gateway configuration is working properly.'
  );
  const [testing, setTesting] = useState(false);

  const clearSuccess = useCallback(() => setSuccessMessage(''), []);
  useAutoDismissMessage(successMessage, clearSuccess, 2000);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMessage('');
      try {
        const settings = await getWhatsAppSettings();
        if (!active) return;
        const normalized = {
          enabled: Boolean(settings.enabled),
          requestType: settings.requestType === 'POST' ? 'POST' : 'GET',
          apiUrl: settings.apiUrl || '',
        };
        setForm(normalized);
        setSavedSnapshot(normalized);
        setUpdatedMeta({
          updatedAt: settings.updatedAt || '',
          updatedBy: settings.updatedBy || '',
        });
      } catch (err) {
        if (!active) return;
        setErrorMessage(err.message || 'Failed to load Personal WhatsApp settings.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const hasUnsavedChanges =
    form.enabled !== savedSnapshot.enabled ||
    form.requestType !== savedSnapshot.requestType ||
    form.apiUrl.trim() !== savedSnapshot.apiUrl.trim();

  function handleInsertKeyword(token) {
    insertTokenAtCursor(apiUrlInputRef.current, form.apiUrl, token, (nextUrl) => {
      setForm((prev) => ({ ...prev, apiUrl: nextUrl }));
      if (fieldErrors.apiUrl) setFieldErrors((prev) => ({ ...prev, apiUrl: '' }));
    });
  }

  async function persistSettings(nextPayload, successText) {
    setErrorMessage('');
    setSuccessMessage('');

    const errs = validateWhatsAppSettingsForm({
      requestType: nextPayload.requestType,
      apiUrl: nextPayload.apiUrl,
      requireUrl: true,
    });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setErrorMessage(firstErrorMessage(errs));
      return false;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const data = await saveWhatsAppSettings({
        enabled: true,
        requestType: nextPayload.requestType,
        apiUrl: String(nextPayload.apiUrl || '').trim(),
        requireUrl: true,
      });
      const s = data.settings || nextPayload;
      const normalized = {
        enabled: Boolean(s.enabled),
        requestType: s.requestType === 'POST' ? 'POST' : 'GET',
        apiUrl: s.apiUrl || '',
      };
      setForm(normalized);
      setSavedSnapshot(normalized);
      setUpdatedMeta({
        updatedAt: s.updatedAt || '',
        updatedBy: s.updatedBy || '',
      });
      setSuccessMessage(successText || data.message || 'Personal WhatsApp settings saved.');
      return true;
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setErrorMessage(err.message || 'Failed to save Personal WhatsApp settings.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    await persistSettings(form, 'Personal WhatsApp settings saved successfully.');
  }

  function handleReset() {
    setForm(savedSnapshot);
    setFieldErrors({});
    setErrorMessage('');
    setSuccessMessage('');
  }

  function handleOpenTestDialog() {
    setErrorMessage('');
    if (hasUnsavedChanges) {
      setErrorMessage('Please save your Personal WhatsApp settings before testing.');
      return;
    }
    if (!savedSnapshot.apiUrl.trim()) {
      setErrorMessage('Please enter and save a valid Personal WhatsApp API URL before testing.');
      return;
    }
    setTestOpen(true);
  }

  async function handleSendTestWhatsApp(e) {
    e.preventDefault();
    const digits = testMobile.replace(/\D+/g, '');
    if (digits.length < 10) {
      return;
    }
    setTesting(true);
    try {
      await testWhatsAppSettings({
        to: digits,
        message: testMessage.trim(),
      });
      setTestOpen(false);
    } catch {
      setTestOpen(false);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="extras-wa-wrapper">
      <ExtrasAlertBanners errorMessage={errorMessage} />

      <div className="extras-wa-card">
        <div className="extras-wa-header">
          <div>
            <h2 className="extras-wa-title">Personal Whatsapp Settings</h2>
            {updatedMeta.updatedAt && savedSnapshot.apiUrl && (
              <p className="extras-wa-meta">
                Last saved {formatUpdatedTime(updatedMeta.updatedAt)}
                {updatedMeta.updatedBy ? ` by ${updatedMeta.updatedBy}` : ''}
              </p>
            )}
          </div>
        </div>

        {loading ? (
          <div className="extras-wa-loading">Loading Personal WhatsApp settings...</div>
        ) : (
          <form
            className="extras-wa-form"
            onSubmit={handleSubmit}
            onKeyDown={handleFormEnterKeyDown}
            noValidate
          >
            <div className="extras-wa-row">
              <label htmlFor="wa-request-type" className="extras-wa-label">
                Request Type
              </label>
              <div className="extras-wa-control-col">
                <RoundedSelect
                  id="wa-request-type"
                  className={`extras-wa-pill-select ${fieldErrors.requestType ? 'ri-input-invalid' : ''}`}
                  value={form.requestType}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, requestType: e.target.value }));
                    if (fieldErrors.requestType) {
                      setFieldErrors((prev) => ({ ...prev, requestType: '' }));
                    }
                    if (errorMessage) setErrorMessage('');
                    if (successMessage) setSuccessMessage('');
                  }}
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </RoundedSelect>
                {fieldErrors.requestType && (
                  <span className="ri-field-error">{fieldErrors.requestType}</span>
                )}
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="wa-api-url" className="extras-wa-label">
                API URL
              </label>
              <div className="extras-wa-control-col">
                <input
                  ref={apiUrlInputRef}
                  id="wa-api-url"
                  type="url"
                  className={`extras-wa-pill-input ${fieldErrors.apiUrl ? 'ri-input-invalid' : ''}`}
                  placeholder="https://api.example.com/send?mobile=[MOBILE_NO]&text=[CONTENT]"
                  value={form.apiUrl}
                  maxLength={1000}
                  aria-invalid={Boolean(fieldErrors.apiUrl)}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, apiUrl: e.target.value }));
                    if (fieldErrors.apiUrl) {
                      setFieldErrors((prev) => ({ ...prev, apiUrl: '' }));
                    }
                    if (errorMessage) setErrorMessage('');
                    if (successMessage) setSuccessMessage('');
                  }}
                />
                {fieldErrors.apiUrl && (
                  <span className="ri-field-error">{fieldErrors.apiUrl}</span>
                )}
                <div className="extras-wa-keywords">
                  <span>Keywords : </span>
                  {KEYWORD_TOKENS.map((token, idx) => (
                    <span key={token}>
                      {idx > 0 && ', '}
                      <button
                        type="button"
                        className="extras-wa-keyword-btn"
                        title={`Insert ${token} into API URL`}
                        onClick={() => handleInsertKeyword(token)}
                      >
                        {token}
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <ExtrasSettingsBottomBar
              saving={saving}
              canReset={hasUnsavedChanges}
              onReset={handleReset}
              onTest={handleOpenTestDialog}
              testLabel="Test WhatsApp"
              testDisabled={loading}
            />
          </form>
        )}
      </div>

      {testOpen && (
        <div
          className="extras-format-dialog-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !testing) {
              setTestOpen(false);
            }
          }}
        >
          <div className="extras-format-dialog" role="dialog" aria-modal="true" aria-labelledby="test-wa-dialog-title">
            <div className="extras-format-dialog-header">
              <h3 id="test-wa-dialog-title" className="extras-format-dialog-title">
                Test Personal WhatsApp
              </h3>
              <button
                type="button"
                className="extras-format-dialog-close"
                onClick={() => setTestOpen(false)}
                disabled={testing}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSendTestWhatsApp} className="extras-format-dialog-body" noValidate>
              <div className="extras-format-dialog-field">
                <label className="extras-format-dialog-label" htmlFor="test-wa-mobile">
                  Recipient WhatsApp / Mobile Number *
                </label>
                <input
                  id="test-wa-mobile"
                  type="tel"
                  className="extras-wa-pill-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="10-digit mobile number"
                  value={testMobile}
                  onChange={(e) => setTestMobile(e.target.value)}
                  required
                />
              </div>

              <div className="extras-format-dialog-field">
                <label className="extras-format-dialog-label" htmlFor="test-wa-msg">
                  Test Message
                </label>
                <textarea
                  id="test-wa-msg"
                  rows={3}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    fontFamily: 'inherit',
                    fontSize: 13.5,
                    resize: 'none',
                  }}
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                />
              </div>

              <div className="extras-format-dialog-footer">
                <button
                  type="button"
                  className="extras-wa-reset-btn"
                  onClick={() => setTestOpen(false)}
                  disabled={testing}
                >
                  Close
                </button>
                <button type="submit" className="extras-screenshot-submit" disabled={testing}>
                  {testing ? 'Sending...' : 'Send Test WhatsApp'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
