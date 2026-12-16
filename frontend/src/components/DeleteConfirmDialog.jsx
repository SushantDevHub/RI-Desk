import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isConfirmKeywordMatched } from '../utils/formValidation.js';
import '../styles/DeleteConfirmDialog.css';

function DefaultTrashIcon({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v5M14 11v5" />
    </svg>
  );
}

/**
 * Shared two-step confirmation dialog for every destructive delete action:
 * 1. Displays the standard delete prompt with "Cancel" and "Yes, Delete".
 * 2. Clicking "Yes, Delete" opens a confirmation popup requiring the user to type "delete" first.
 */
export default function DeleteConfirmDialog({
  open,
  variant = 'ticket',
  titleId,
  title,
  finalTitle = 'Confirm Deletion',
  requiredWord = 'delete',
  icon,
  error = '',
  loading = false,
  confirmLabel = 'Yes, Delete',
  finalConfirmLabel = 'Confirm Delete',
  loadingLabel = 'Deleting...',
  closeOnOverlayClick = true,
  usePortal = false,
  onCancel,
  onConfirm,
  children,
}) {
  const generatedId = useId();
  const inputId = `${generatedId}-confirm-delete`;
  const popupTitleId = `${generatedId}-confirm-popup-title`;

  const [showTypePopup, setShowTypePopup] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [validationError, setValidationError] = useState('');
  const inputRef = useRef(null);

  const normalizedWord = String(requiredWord || 'delete').trim().toLowerCase() || 'delete';
  const isMatched = isConfirmKeywordMatched(confirmText, normalizedWord);
  const isEmployeeVariant = variant === 'employee';

  useEffect(() => {
    setShowTypePopup(false);
    setConfirmText('');
    setValidationError('');
  }, [open, title]);

  useEffect(() => {
    if (!open || !showTypePopup) return undefined;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, showTypePopup]);

  if (!open) {
    return null;
  }

  function handleOpenTypePopup() {
    if (loading) return;
    setConfirmText('');
    setValidationError('');
    setShowTypePopup(true);
  }

  function handleCancelAll() {
    if (loading) return;
    setShowTypePopup(false);
    setConfirmText('');
    setValidationError('');
    onCancel?.();
  }

  function handleFinalSubmit(event) {
    event.preventDefault();
    if (loading) return;
    if (!isConfirmKeywordMatched(confirmText, normalizedWord)) {
      setValidationError(`Please type "${normalizedWord}" first to confirm.`);
      inputRef.current?.focus();
      return;
    }
    setValidationError('');
    onConfirm?.();
  }

  function handleBackdropMouseDown(event) {
    event.stopPropagation();
    if (
      closeOnOverlayClick &&
      event.target === event.currentTarget &&
      !loading
    ) {
      handleCancelAll();
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && !loading) {
      handleCancelAll();
    }
  }

  const overlayClass = isEmployeeVariant
    ? 'delete-dialog-overlay'
    : 'ticket-dialog-overlay';
  const dialogClass = isEmployeeVariant
    ? 'delete-dialog'
    : 'ticket-delete-dialog';
  const iconWrapClass = isEmployeeVariant
    ? 'delete-dialog-icon'
    : 'ticket-delete-symbol';
  const actionsClass = isEmployeeVariant
    ? 'delete-dialog-actions'
    : 'ticket-dialog-actions';
  const cancelBtnClass = isEmployeeVariant
    ? 'delete-cancel-btn'
    : 'ticket-cancel-button';
  const confirmBtnClass = isEmployeeVariant
    ? 'delete-confirm-btn'
    : 'ticket-confirm-delete';

  const dialogMarkup = (
    <div
      className={overlayClass}
      style={usePortal ? { zIndex: 1450 } : undefined}
      onMouseDown={handleBackdropMouseDown}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={handleKeyDown}
    >
      {!showTypePopup ? (
        <section
          className={dialogClass}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
        >
          <div className={iconWrapClass} aria-hidden="true">
            {icon || <DefaultTrashIcon size={isEmployeeVariant ? 28 : 18} />}
          </div>

          <h2 id={titleId}>{title}</h2>

          {children}

          {error && (
            <div className="ticket-dialog-error" role="alert">
              {error}
            </div>
          )}

          <div className={actionsClass}>
            <button
              type="button"
              className={cancelBtnClass}
              onClick={handleCancelAll}
              disabled={loading}
            >
              Cancel
            </button>

            <button
              type="button"
              className={confirmBtnClass}
              onClick={handleOpenTypePopup}
              disabled={loading}
            >
              {confirmLabel}
            </button>
          </div>
        </section>
      ) : (
        <section
          className={dialogClass}
          role="dialog"
          aria-modal="true"
          aria-labelledby={popupTitleId}
          onClick={(e) => e.stopPropagation()}
        >
          <h2 id={popupTitleId}>{finalTitle}</h2>

          <p>
            Please type <strong>{normalizedWord}</strong> first to confirm.
          </p>

          {error && (
            <div className="ticket-dialog-error" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleFinalSubmit} noValidate>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              className="delete-confirm-input"
              value={confirmText}
              onChange={(e) => {
                setConfirmText(e.target.value);
                if (validationError) setValidationError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isMatched && !loading) {
                  e.preventDefault();
                  setValidationError(`Please type "${normalizedWord}" first to confirm.`);
                }
              }}
              placeholder={`Type ${normalizedWord}`}
              aria-label={`Type ${normalizedWord} to confirm`}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={loading}
              aria-describedby={validationError ? `${inputId}-error` : undefined}
            />
            {validationError && (
              <span
                id={`${inputId}-error`}
                className="delete-confirm-error"
                role="alert"
              >
                {validationError}
              </span>
            )}

            <div className={actionsClass}>
              <button
                type="button"
                className={cancelBtnClass}
                onClick={handleCancelAll}
                disabled={loading}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={confirmBtnClass}
                disabled={loading || !isMatched}
              >
                {loading ? loadingLabel : finalConfirmLabel}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(dialogMarkup, document.body);
  }

  return dialogMarkup;
}
