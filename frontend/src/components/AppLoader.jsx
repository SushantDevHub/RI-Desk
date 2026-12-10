export default function AppLoader({
  message = 'Loading RI-Desk...',
  compact = false,
}) {
  return (
    <div
      className={`ri-app-loader ${compact ? 'is-compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={message}
    >
      <div className="ri-loader-card">
        <div className="ri-loader-orbit" aria-hidden="true">
          <span className="ri-loader-halo" />
          <span className="ri-loader-ring-outer" />
          <span className="ri-loader-ring-inner" />
          <span className="ri-loader-core">
            <span className="ri-loader-monogram">RI</span>
          </span>
        </div>

        <div className="ri-loader-brand">
          <span className="ri-loader-brand-ri">RI-</span>
          <span className="ri-loader-brand-desk">Desk</span>
        </div>

        <div className="ri-loader-progress" aria-hidden="true">
          <span className="ri-loader-progress-bar" />
        </div>

        <div className="ri-loader-status">
          <span>{message}</span>
          <span className="ri-loader-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
      </div>
    </div>
  );
}
