export function ExtrasAlertBanners({ successMessage, errorMessage }) {
  return (
    <>
      {successMessage && (
        <div className="extras-alert-banner success" role="status">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="extras-alert-banner error" role="alert">
          <span>{errorMessage}</span>
        </div>
      )}
    </>
  );
}

export function ExtrasSettingsBottomBar({
  saving,
  toggling = false,
  loading,
  canReset,
  onReset,
  enabled,
  switchAriaLabel,
  onToggleNotification,
  onOpenEditFormat,
}) {
  return (
    <div className="extras-wa-row extras-wa-actions-row">
      <div className="extras-wa-label-spacer" aria-hidden="true" />
      <div className="extras-wa-bottom-bar">
        <div className="extras-wa-actions">
          <button
            type="submit"
            className="extras-screenshot-submit"
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          <button
            type="button"
            className="extras-wa-reset-btn"
            onClick={onReset}
            disabled={saving || !canReset}
          >
            Reset
          </button>
        </div>

        <div className="extras-wa-footer-right">
          <div className="extras-wa-notify-switch-wrap">
            <span className="extras-wa-notify-label">Notification</span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={switchAriaLabel}
              title={switchAriaLabel}
              className={`extras-wa-switch ${enabled ? 'is-on' : ''}`}
              onClick={onToggleNotification}
              disabled={loading || saving || toggling}
            >
              <span className="extras-wa-switch-thumb" />
            </button>
          </div>
          <button
            type="button"
            className="extras-wa-edit-format-btn"
            onClick={onOpenEditFormat}
            disabled={loading || saving}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
            </svg>
            <span>Edit Format</span>
          </button>
        </div>
      </div>
    </div>
  );
}
