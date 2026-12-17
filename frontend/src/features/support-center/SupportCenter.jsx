import { useState, useEffect } from 'react';
import RaiseTicketForm from '../raise-ticket/RaiseTicketForm.jsx';
import LiveTicketTracker from './LiveTicketTracker.jsx';
import { getStoredClientProfile } from './supportCenterApi.js';
import './SupportCenter.css';

export default function SupportCenter({
  initialTab = 'raise',
  initialTicketId = '',
  onBack,
  backLabel = 'Back to Login',
  embedded = false,
  showModeSwitcher = true,
  showHeader = showModeSwitcher,
  initialClient = null,
}) {
  const [activeTab, setActiveTab] = useState(
    initialTab === 'track' ? 'track' : 'raise'
  );
  const [clientSession, setClientSession] = useState(
    () => initialClient || getStoredClientProfile()
  );

  useEffect(() => {
    if (initialTab === 'track' || initialTab === 'raise') {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialClient) setClientSession(initialClient);
  }, [initialClient]);

  return (
    <div className={embedded ? 'sc-shell' : 'sc-page'}>
      <div className="sc-container">
        {showHeader && (
          <header className="sc-card sc-topbar">
            <div className="sc-client-id">
              <img
                src="/ridesk-logo.svg"
                alt="RI-Desk"
                className="sc-logo"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <h1 className="sc-title">Support Center</h1>
            </div>

            {typeof onBack === 'function' && (
              <button type="button" className="sc-btn sc-btn-ghost" onClick={onBack}>
                ← {backLabel}
              </button>
            )}
          </header>
        )}

        {showModeSwitcher && (
          <div className="sc-tabs" role="tablist" aria-label="Support options">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'raise'}
              className={`sc-card sc-tab ${activeTab === 'raise' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('raise')}
            >
              <span className="sc-icon-badge is-raise" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
                  <path d="M9 12h6" />
                  <path d="M12 9v6" />
                </svg>
              </span>
              <span>
                <strong>Raise Support Ticket</strong>
                <small>Report a new issue</small>
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'track'}
              className={`sc-card sc-tab ${activeTab === 'track' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('track')}
            >
              <span className="sc-icon-badge is-track" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9" />
                  <path d="M7.8 4.7a6.14 6.14 0 0 0-.8 7.5" />
                  <circle cx="12" cy="9" r="2" />
                  <path d="M16.2 4.8c2 2 2.26 5.11.8 7.47" />
                  <path d="M19.1 1.9a9.96 9.96 0 0 1 0 14.1" />
                  <path d="M9.5 18h5" />
                  <path d="m8 22 4-11 4 11" />
                </svg>
              </span>
              <span>
                <strong>Track Live Ticket</strong>
                <small>Check ticket progress</small>
              </span>
            </button>
          </div>
        )}

        <section>
          {activeTab === 'raise' ? (
            <div className="sc-raise-wrap">
              <RaiseTicketForm
                embedded={true}
                showHeader={false}
                initialClient={clientSession}
                onTrackTicket={showModeSwitcher ? () => setActiveTab('track') : undefined}
              />
            </div>
          ) : (
            <LiveTicketTracker
              sessionClient={clientSession}
              onSessionChange={setClientSession}
              onRaiseTicket={showModeSwitcher ? () => setActiveTab('raise') : undefined}
              initialTicketId={initialTicketId}
            />
          )}
        </section>
      </div>
    </div>
  );
}
