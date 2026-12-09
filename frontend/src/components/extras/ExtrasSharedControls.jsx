export function ExtrasAlertBanners({ errorMessage }) {
  return (
    <>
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
  canReset,
  onReset,
  onTest,
  testLabel = 'Test',
  testDisabled = false,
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
          {typeof onTest === 'function' && (
            <button
              type="button"
              className="extras-wa-edit-format-btn"
              onClick={onTest}
              disabled={saving || testDisabled}
            >
              <span>{testLabel}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
