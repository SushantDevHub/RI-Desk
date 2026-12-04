import { useState, useEffect, useRef } from 'react';
import { saveWhatsAppNotificationFormat } from '../../api/extrasApi.js';
import {
  validateWhatsAppNotificationFormat,
  firstErrorMessage,
} from '../../utils/formValidation.js';
import { formatUpdatedTime, insertTokenAtCursor } from './extrasUtils.js';

const DEFAULT_WA_KEYWORDS = [
  '[CLIENT_NAME]',
  '[TICKET_NO]',
  '[SUBJECT]',
  '[STATUS]',
  '[MOBILE_NO]',
];

const MAX_FORMAT_LENGTH = 165;

export function NotificationFormatDialog({
  open,
  title = 'WhatsApp Notification Format',
  showSubject = false,
  initialSubject = '',
  initialValue = '',
  keywords = DEFAULT_WA_KEYWORDS,
  subjectPlaceholder = 'Update on Ticket #[TICKET_NO] - [SUBJECT]',
  messagePlaceholder = 'Hello [CLIENT_NAME], update on Ticket #[TICKET_NO] ([SUBJECT]): status is now [STATUS].',
  updatedMeta = { updatedAt: '', updatedBy: '' },
  validateFn = validateWhatsAppNotificationFormat,
  onSaveRequest = saveWhatsAppNotificationFormat,
  onClose,
  onSaved,
}) {
  const [subjectText, setSubjectText] = useState(initialSubject);
  const [messageText, setMessageText] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const textareaRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setSubjectText(String(initialSubject || ''));
    setMessageText(String(initialValue || ''));
    setErrorMessage('');
    setFieldErrors({});
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialSubject, initialValue]);

  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !saving) {
        onClose?.();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  function handleInsertKeyword(token) {
    insertTokenAtCursor(textareaRef.current, messageText, token, (nextText) => {
      setMessageText(nextText.slice(0, MAX_FORMAT_LENGTH));
      if (fieldErrors.notificationFormat) {
        setFieldErrors((prev) => ({ ...prev, notificationFormat: '' }));
      }
      if (errorMessage) setErrorMessage('');
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage('');

    const payload = showSubject
      ? {
          notificationSubject: subjectText.trim(),
          notificationFormat: messageText.trim(),
        }
      : {
          notificationFormat: messageText.trim(),
        };

    const errs = validateFn(payload);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setErrorMessage(firstErrorMessage(errs));
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const data = await onSaveRequest(payload);
      const savedMessage = String(
        data.format?.notificationFormat ?? data.settings?.notificationFormat ?? messageText.trim()
      );
      const savedSubject = String(
        data.format?.notificationSubject ?? data.settings?.notificationSubject ?? subjectText.trim()
      );
      onSaved?.({
        notificationSubject: savedSubject,
        notificationFormat: savedMessage,
        updatedAt: data.format?.updatedAt || data.settings?.updatedAt || '',
        updatedBy: data.format?.updatedBy || data.settings?.updatedBy || '',
        message: data.message || 'Notification format saved successfully.',
      });
      onClose?.();
    } catch (err) {
      if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      setErrorMessage(err.message || 'Failed to save notification format.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="extras-format-dialog-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose?.();
        }
      }}
    >
      <div
        className="extras-format-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="extras-format-dialog-title"
      >
        <div className="extras-format-dialog-header">
          <div>
            <h3 id="extras-format-dialog-title" className="extras-format-dialog-title">
              {title}
            </h3>
            {updatedMeta?.updatedAt && (initialValue || initialSubject) && (
              <p className="extras-wa-meta">
                Last saved {formatUpdatedTime(updatedMeta.updatedAt)}
                {updatedMeta.updatedBy ? ` by ${updatedMeta.updatedBy}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            className="extras-format-dialog-close"
            onClick={() => !saving && onClose?.()}
            aria-label="Close Edit Format dialog"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="extras-format-dialog-body" noValidate>
          {errorMessage && (
            <div className="extras-alert-banner error" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}

          {showSubject && (
            <div className="extras-format-dialog-field">
              <label htmlFor="extras-format-subject" className="extras-format-dialog-label">
                Email Subject
              </label>
              <input
                id="extras-format-subject"
                type="text"
                maxLength={255}
                className={`extras-wa-pill-input ${
                  fieldErrors.notificationSubject ? 'ri-input-invalid' : ''
                }`}
                placeholder={subjectPlaceholder}
                value={subjectText}
                aria-invalid={Boolean(fieldErrors.notificationSubject)}
                onChange={(e) => {
                  setSubjectText(e.target.value.slice(0, 255));
                  if (fieldErrors.notificationSubject) {
                    setFieldErrors((prev) => ({ ...prev, notificationSubject: '' }));
                  }
                  if (errorMessage) setErrorMessage('');
                }}
              />
              {fieldErrors.notificationSubject && (
                <span className="ri-field-error">{fieldErrors.notificationSubject}</span>
              )}
            </div>
          )}

          <div className="extras-format-dialog-field">
            <div className="extras-format-dialog-label-row">
              <label htmlFor="wa-notification-format" className="extras-format-dialog-label">
                Notification Message
              </label>
              <span className="extras-wa-char-count">
                {messageText.length}/{MAX_FORMAT_LENGTH}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="wa-notification-format"
              rows={5}
              maxLength={MAX_FORMAT_LENGTH}
              className={`extras-wa-textarea ${
                fieldErrors.notificationFormat ? 'ri-input-invalid' : ''
              }`}
              placeholder={messagePlaceholder}
              value={messageText}
              aria-invalid={Boolean(fieldErrors.notificationFormat)}
              onChange={(e) => {
                setMessageText(e.target.value.slice(0, MAX_FORMAT_LENGTH));
                if (fieldErrors.notificationFormat) {
                  setFieldErrors((prev) => ({ ...prev, notificationFormat: '' }));
                }
                if (errorMessage) setErrorMessage('');
              }}
            />
            {fieldErrors.notificationFormat && (
              <span className="ri-field-error">{fieldErrors.notificationFormat}</span>
            )}
            <div className="extras-wa-keywords">
              <span>Keywords : </span>
              {keywords.map((token, idx) => (
                <span key={token}>
                  {idx > 0 && ', '}
                  <button
                    type="button"
                    className="extras-wa-keyword-btn"
                    title={`Insert ${token} into Notification Message`}
                    onClick={() => handleInsertKeyword(token)}
                  >
                    {token}
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="extras-format-dialog-footer">
            <button
              type="button"
              className="extras-wa-reset-btn"
              onClick={() => !saving && onClose?.()}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="extras-screenshot-submit"
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save Format'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function WhatsAppNotificationFormatDialog(props) {
  return <NotificationFormatDialog {...props} />;
}
