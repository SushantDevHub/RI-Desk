import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useState, useEffect, useCallback } from 'react';
import {
  getEmailSettings,
  saveEmailSettings,
  testEmailSettings,
} from './extrasApi.js';
import {
  validateEmailSettingsForm,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import { formatUpdatedTime, useAutoDismissMessage } from './extrasUtils.js';
import { ExtrasAlertBanners, ExtrasSettingsBottomBar } from './ExtrasSharedControls.jsx';

const EMAIL_ENCRYPTIONS = ['SSL', 'TLS'];

const DEFAULT_FORM = {
  enabled: false,
  provider: 'SMTP',
  host: '',
  port: '',
  username: '',
  password: '',
  encryption: 'SSL',
};

export default function EmailSettingsPanel() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState(DEFAULT_FORM);
  const [hasSavedPassword, setHasSavedPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [updatedMeta, setUpdatedMeta] = useState({ updatedAt: '', updatedBy: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testSubject, setTestSubject] = useState('RI-Desk Email SMTP Test');
  const [testMessage, setTestMessage] = useState(
    'This is a test email from RI-Desk to verify your SMTP configuration.'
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
        const s = await getEmailSettings();
        if (!active) return;
        const normalized = {
          enabled: Boolean(s.enabled),
          provider: s.provider || 'SMTP',
          host: s.host || '',
          port: s.port ? String(s.port) : '',
          username: s.username || '',
          password: '',
          encryption: s.encryption || 'SSL',
        };
        setForm(normalized);
        setSavedSnapshot(normalized);
        setHasSavedPassword(Boolean(s.hasPassword));
        setUpdatedMeta({
          updatedAt: s.updatedAt || '',
          updatedBy: s.updatedBy || '',
        });
      } catch (err) {
        if (!active) return;
        setErrorMessage(err.message || 'Failed to load Email settings.');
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
    form.provider !== savedSnapshot.provider ||
    form.host.trim() !== savedSnapshot.host.trim() ||
    String(form.port).trim() !== String(savedSnapshot.port).trim() ||
    form.username.trim() !== savedSnapshot.username.trim() ||
    form.password !== '' ||
    form.encryption !== savedSnapshot.encryption;

  function handleFieldChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    if (errorMessage) setErrorMessage('');
    if (successMessage) setSuccessMessage('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const errs = validateEmailSettingsForm({
      ...form,
      hasSavedPassword,
    });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setErrorMessage(firstErrorMessage(errs));
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const data = await saveEmailSettings({
        enabled: true,
        provider: form.provider,
        host: form.host.trim(),
        port: String(form.port).trim(),
        username: form.username.trim(),
        ...(form.password !== '' ? { password: form.password } : {}),
        encryption: form.encryption,
        requireFields: true,
      });
      const s = data.settings || form;
      const normalized = {
        enabled: Boolean(s.enabled),
        provider: s.provider || form.provider,
        host: s.host || form.host.trim(),
        port: s.port ? String(s.port) : String(form.port).trim(),
        username: s.username || form.username.trim(),
        password: '',
        encryption: s.encryption || form.encryption,
      };
      setForm(normalized);
      setSavedSnapshot(normalized);
      setHasSavedPassword(Boolean(s.hasPassword || form.password !== ''));
      setShowPassword(false);
      setUpdatedMeta({
        updatedAt: s.updatedAt || updatedMeta.updatedAt,
        updatedBy: s.updatedBy || updatedMeta.updatedBy,
      });
      setSuccessMessage(data.message || 'Email settings saved successfully.');
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setErrorMessage(err.message || 'Failed to save Email settings.');
    } finally {
      setSaving(false);
    }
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
      setErrorMessage('Please save your Email settings before testing.');
      return;
    }
    if (!savedSnapshot.host || !savedSnapshot.username) {
      setErrorMessage('Please configure and save your SMTP settings before testing.');
      return;
    }
    setTestTo((prev) => prev || savedSnapshot.username || '');
    setTestOpen(true);
  }

  async function handleSendTestEmail(e) {
    e.preventDefault();
    const cleanTo = testTo.trim();
    if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      return;
    }
    setTesting(true);
    try {
      await testEmailSettings({
        to: cleanTo,
        subject: testSubject.trim(),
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
            <h2 className="extras-wa-title">Email Settings</h2>
            {updatedMeta.updatedAt && savedSnapshot.host && (
              <p className="extras-wa-meta">
                Last saved {formatUpdatedTime(updatedMeta.updatedAt)}
                {updatedMeta.updatedBy ? ` by ${updatedMeta.updatedBy}` : ''}
              </p>
            )}
          </div>
        </div>

        {loading ? (
          <div className="extras-wa-loading">Loading Email settings...</div>
        ) : (
          <form
            className="extras-wa-form"
            onSubmit={handleSubmit}
            onKeyDown={handleFormEnterKeyDown}
            noValidate
          >
            <div className="extras-wa-row">
              <label htmlFor="email-provider" className="extras-wa-label">
                Email Provider
              </label>
              <div className="extras-wa-control-col">
                <input
                  id="email-provider"
                  type="text"
                  readOnly
                  className="extras-email-provider-pill"
                  value="SMTP"
                />
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="email-host" className="extras-wa-label">
                Host <span className="extras-req-star">*</span>
              </label>
              <div className="extras-wa-control-col">
                <input
                  id="email-host"
                  type="text"
                  className={`extras-wa-pill-input extras-email-input ${
                    fieldErrors.host ? 'ri-input-invalid' : ''
                  }`}
                  placeholder="SMTP Host"
                  value={form.host}
                  maxLength={255}
                  aria-invalid={Boolean(fieldErrors.host)}
                  onChange={(e) => handleFieldChange('host', e.target.value)}
                />
                {fieldErrors.host && (
                  <span className="ri-field-error">{fieldErrors.host}</span>
                )}
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="email-port" className="extras-wa-label">
                Port <span className="extras-req-star">*</span>
              </label>
              <div className="extras-wa-control-col">
                <input
                  id="email-port"
                  type="text"
                  inputMode="numeric"
                  className={`extras-wa-pill-input extras-email-input ${
                    fieldErrors.port ? 'ri-input-invalid' : ''
                  }`}
                  placeholder="SMTP PORT"
                  value={form.port}
                  maxLength={5}
                  aria-invalid={Boolean(fieldErrors.port)}
                  onChange={(e) =>
                    handleFieldChange('port', e.target.value.replace(/\D/g, '').slice(0, 5))
                  }
                />
                {fieldErrors.port && (
                  <span className="ri-field-error">{fieldErrors.port}</span>
                )}
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="email-username" className="extras-wa-label">
                Username <span className="extras-req-star">*</span>
              </label>
              <div className="extras-wa-control-col">
                <input
                  id="email-username"
                  type="text"
                  className={`extras-wa-pill-input extras-email-input ${
                    fieldErrors.username ? 'ri-input-invalid' : ''
                  }`}
                  placeholder="Email Username"
                  value={form.username}
                  maxLength={255}
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.username)}
                  onChange={(e) => handleFieldChange('username', e.target.value)}
                />
                {fieldErrors.username && (
                  <span className="ri-field-error">{fieldErrors.username}</span>
                )}
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="email-password" className="extras-wa-label">
                Password <span className="extras-req-star">*</span>
              </label>
              <div className="extras-wa-control-col">
                <div className="extras-email-pwd-wrap">
                  <input
                    id="email-password"
                    type={showPassword ? 'text' : 'password'}
                    className={`extras-wa-pill-input extras-email-input extras-email-pwd-input ${
                      fieldErrors.password ? 'ri-input-invalid' : ''
                    }`}
                    placeholder={
                      hasSavedPassword
                        ? '•••••••• (saved — leave blank to keep current)'
                        : 'Email Password'
                    }
                    value={form.password}
                    maxLength={500}
                    autoComplete="new-password"
                    aria-invalid={Boolean(fieldErrors.password)}
                    onChange={(e) => handleFieldChange('password', e.target.value)}
                  />
                  <button
                    type="button"
                    className="extras-email-pwd-eye"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <span className="ri-field-error">{fieldErrors.password}</span>
                )}
              </div>
            </div>

            <div className="extras-wa-row">
              <label htmlFor="email-encryption" className="extras-wa-label">
                Encryption <span className="extras-req-star">*</span>
              </label>
              <div className="extras-wa-control-col">
                <RoundedSelect
                  id="email-encryption"
                  className={`extras-wa-pill-select extras-email-input extras-email-enc-select ${
                    fieldErrors.encryption ? 'ri-input-invalid' : ''
                  }`}
                  value={form.encryption}
                  onChange={(e) => handleFieldChange('encryption', e.target.value)}
                >
                  {EMAIL_ENCRYPTIONS.map((enc) => (
                    <option key={enc} value={enc}>
                      {enc}
                    </option>
                  ))}
                </RoundedSelect>
                {fieldErrors.encryption && (
                  <span className="ri-field-error">{fieldErrors.encryption}</span>
                )}
              </div>
            </div>

            <ExtrasSettingsBottomBar
              saving={saving}
              canReset={hasUnsavedChanges}
              onReset={handleReset}
              onTest={handleOpenTestDialog}
              testLabel="Test Email"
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
          <div className="extras-format-dialog" role="dialog" aria-modal="true" aria-labelledby="test-email-dialog-title">
            <div className="extras-format-dialog-header">
              <h3 id="test-email-dialog-title" className="extras-format-dialog-title">
                Test Email SMTP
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
            <form onSubmit={handleSendTestEmail} className="extras-format-dialog-body" noValidate>
              <div className="extras-format-dialog-field">
                <label className="extras-format-dialog-label" htmlFor="test-email-to">
                  Recipient Email *
                </label>
                <input
                  id="test-email-to"
                  type="email"
                  className="extras-wa-pill-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  placeholder="recipient@example.com"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  required
                />
              </div>

              <div className="extras-format-dialog-field">
                <label className="extras-format-dialog-label" htmlFor="test-email-subject">
                  Subject
                </label>
                <input
                  id="test-email-subject"
                  type="text"
                  className="extras-wa-pill-input"
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  value={testSubject}
                  onChange={(e) => setTestSubject(e.target.value)}
                />
              </div>

              <div className="extras-format-dialog-field">
                <label className="extras-format-dialog-label" htmlFor="test-email-msg">
                  Message
                </label>
                <textarea
                  id="test-email-msg"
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
                  {testing ? 'Sending...' : 'Send Test Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
