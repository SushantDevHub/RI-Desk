import { Suspense, lazy, useEffect, useState } from 'react';
import '../../styles/ClientAnalyticsPage.css';

const loadEmployeeAnalyticsPage = () => import('./EmployeeAnalyticsPage.jsx');
const loadClientAnalyticsPage = () => import('./ClientAnalyticsPage.jsx');

const EmployeeAnalyticsPage = lazy(loadEmployeeAnalyticsPage);
const ClientAnalyticsPage = lazy(loadClientAnalyticsPage);

const ANALYTICS_CHUNK_LOADERS = {
  employees: loadEmployeeAnalyticsPage,
  clients: loadClientAnalyticsPage,
};

export default function AnalyticsPage({ activeMode = 'employees', onModeChange }) {
  const [mode, setMode] = useState(activeMode === 'clients' ? 'clients' : 'employees');

  useEffect(() => {
    setMode(activeMode === 'clients' ? 'clients' : 'employees');
  }, [activeMode]);

  function handleSelectMode(nextMode) {
    setMode(nextMode);
    if (typeof onModeChange === 'function') {
      onModeChange(nextMode);
    }
  }

  useEffect(() => {
    if (navigator?.connection?.saveData) return undefined;
    const nextMode = mode === 'clients' ? 'employees' : 'clients';
    const warmSibling = () => {
      ANALYTICS_CHUNK_LOADERS[nextMode]?.().catch(() => {});
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(warmSibling, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(warmSibling, 350);
    return () => window.clearTimeout(timer);
  }, [mode]);

  return (
    <div className="analytics-shell">
      <div className="analytics-shell-header">
        <h1 className="db-page-title" style={{ marginBottom: 2 }}>
          Analytics
        </h1>
      </div>

      <div className="analytics-tab-bar" role="tablist" aria-label="Analytics Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'employees'}
          className={`analytics-tab-btn ${mode === 'employees' ? 'active' : ''}`}
          onMouseEnter={() => loadEmployeeAnalyticsPage().catch(() => {})}
          onFocus={() => loadEmployeeAnalyticsPage().catch(() => {})}
          onClick={() => handleSelectMode('employees')}
        >
          Employee Analytics
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'clients'}
          className={`analytics-tab-btn ${mode === 'clients' ? 'active' : ''}`}
          onMouseEnter={() => loadClientAnalyticsPage().catch(() => {})}
          onFocus={() => loadClientAnalyticsPage().catch(() => {})}
          onClick={() => handleSelectMode('clients')}
        >
          Client Analytics
        </button>
      </div>

      <div key={mode} className="ri-page-enter">
        <Suspense
          fallback={
            <div className="client-analytics-state" role="status">
              Loading {mode === 'clients' ? 'client' : 'employee'} analytics…
            </div>
          }
        >
          {mode === 'clients' ? (
            <ClientAnalyticsPage showPageTitle={false} />
          ) : (
            <EmployeeAnalyticsPage showPageTitle={false} />
          )}
        </Suspense>
      </div>
    </div>
  );
}
