import WhatsAppSettingsPanel from '../components/extras/WhatsAppSettingsPanel.jsx';
import EmailSettingsPanel from '../components/extras/EmailSettingsPanel.jsx';
import { EXTRAS_SUBMENUS } from '../config/extrasConfig.js';
import './ExtrasPage.css';
import './DashboardPage.css';
import './TicketManagementPage.css';

function renderTabIcon(key) {
  if (key === 'email') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <polyline points="22,6 12,13 2,6" />
      </svg>
    );
  }
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

export default function ExtrasPage({
  activeSubTab = 'whatsapp',
  onSelectSubTab,
}) {
  const currentKey =
    EXTRAS_SUBMENUS.find((item) => item.key === activeSubTab)?.key || 'whatsapp';

  return (
    <div className="extras-page">
      <div className="extras-top-bar" role="tablist" aria-label="Extras settings tabs">
        {EXTRAS_SUBMENUS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={currentKey === item.key}
            className={`extras-tab-toggle-pill ${
              currentKey === item.key ? 'active' : ''
            }`}
            onClick={() => onSelectSubTab?.(item.key)}
          >
            {renderTabIcon(item.key)}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {currentKey === 'email' ? <EmailSettingsPanel /> : <WhatsAppSettingsPanel />}
    </div>
  );
}
