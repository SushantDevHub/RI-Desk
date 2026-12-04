import { useState, useEffect, useRef, useCallback } from 'react';
import { getWhatsAppSettings, saveWhatsAppSettings } from '../../api/extrasApi.js';
import { validateWhatsAppSettingsForm, firstErrorMessage } from '../../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import {
  formatUpdatedTime,
  insertTokenAtCursor,
  useAutoDismissMessage,
} from './extrasUtils.js';
import { ExtrasAlertBanners, ExtrasSettingsBottomBar } from './ExtrasSharedControls.jsx';
import WhatsAppNotificationFormatDialog from './WhatsAppNotificationFormatPanel.jsx';

const DEFAULT_FORM = {
  enabled: false,
  requestType: 'GET',
  apiUrl: '',
};

const KEYWORD_TOKENS = ['[MOBILE_NO]', '[CONTENT]'];

export default function WhatsAppSettingsPanel() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState(DEFAULT_FORM);
  const [notificationFormat, setNotificationFormat] = useState('');
  const [updatedMeta, setUpdatedMeta] = useState({ updatedAt: '', updatedBy: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formatDialogOpen, setFormatDialogOpen] = useState(false);
  const apiUrlInputRef = useRef(null);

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
        setNotificationFormat(String(settings.notificationFormat || ''));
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
        enabled: Boolean(nextPayload.enabled),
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
      if (s.notificationFormat !== undefined) {
        setNotificationFormat(String(s.notificationFormat || ''));
      }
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

  async function handleToggleNotificationButton() {
    if (saving || toggling || loading) return;
    const prevEnabled = form.enabled;
    const nextEnabled = !prevEnabled;
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});
    setForm((prev) => ({ ...prev, enabled: nextEnabled }));
    setSavedSnapshot((prev) => ({ ...prev, enabled: nextEnabled }));
    setToggling(true);

    try {
      const data = await saveWhatsAppSettings({ enabled: nextEnabled });
      const savedEnabled =
        data.settings?.enabled !== undefined ? Boolean(data.settings.enabled) : nextEnabled;

      setForm((prev) => ({ ...prev, enabled: savedEnabled }));
      setSavedSnapshot((prev) => ({ ...prev, enabled: savedEnabled }));
      setUpdatedMeta({
        updatedAt: data.settings?.updatedAt || updatedMeta.updatedAt,
        updatedBy: data.settings?.updatedBy || updatedMeta.updatedBy,
      });
    } catch (err) {
      setForm((prev) => ({ ...prev, enabled: prevEnabled }));
      setSavedSnapshot((prev) => ({ ...prev, enabled: prevEnabled }));
      setErrorMessage(err.message || 'Failed to update WhatsApp notification status.');
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="extras-wa-wrapper">
      <ExtrasAlertBanners successMessage={successMessage} errorMessage={errorMessage} />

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
                <select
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
                </select>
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
              toggling={toggling}
              loading={loading}
              canReset={hasUnsavedChanges}
              onReset={handleReset}
              enabled={form.enabled}
              switchAriaLabel={
                form.enabled ? 'Disable WhatsApp Notification' : 'Enable WhatsApp Notification'
              }
              onToggleNotification={handleToggleNotificationButton}
              onOpenEditFormat={() => setFormatDialogOpen(true)}
            />
          </form>
        )}
      </div>

      <WhatsAppNotificationFormatDialog
        open={formatDialogOpen}
        initialValue={notificationFormat}
        updatedMeta={updatedMeta}
        onClose={() => setFormatDialogOpen(false)}
        onSaved={(result) => {
          setNotificationFormat(result.notificationFormat);
          setUpdatedMeta({
            updatedAt: result.updatedAt || updatedMeta.updatedAt,
            updatedBy: result.updatedBy || updatedMeta.updatedBy,
          });
          setErrorMessage('');
          setSuccessMessage(result.message || 'WhatsApp notification format saved successfully.');
        }}
      />
    </div>
  );
}
