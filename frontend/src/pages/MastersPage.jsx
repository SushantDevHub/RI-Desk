import CategoryMasterPanel from '../components/masters/CategoryMasterPanel.jsx';
import StatusMasterPanel from '../components/masters/StatusMasterPanel.jsx';
import DesignationMasterPanel from '../components/masters/DesignationMasterPanel.jsx';
import CatalogMasterPanel from '../components/masters/CatalogMasterPanel.jsx';
import { MASTERS_SUBMENUS } from '../config/mastersConfig.js';
import './MastersPage.css';

export default function MastersPage({ activeSubTab = 'category', onSelectSubTab }) {
  const current =
    MASTERS_SUBMENUS.find((item) => item.key === activeSubTab) || MASTERS_SUBMENUS[0];

  return (
    <div className="masters-page">
      {/* Sub-navigation pills synced with sidebar */}
      <div className="masters-subnav" role="tablist" aria-label="Masters sub-menus">
        {MASTERS_SUBMENUS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={current.key === item.key}
            className={`masters-subnav-tab ${current.key === item.key ? 'active' : ''}`}
            onClick={() => onSelectSubTab?.(item.key)}
          >
            <span>{item.label}</span>
            {!item.ready && <span className="masters-soon-tag">Next</span>}
          </button>
        ))}
      </div>

      {current.key === 'category' ? (
        <CategoryMasterPanel />
      ) : current.key === 'status' ? (
        <StatusMasterPanel />
      ) : current.key === 'designation' ? (
        <DesignationMasterPanel />
      ) : current.key === 'services' || current.key === 'features' ? (
        <CatalogMasterPanel key={current.key} kind={current.key} />
      ) : (
        <div className="masters-placeholder-card">
          <span className="masters-soon-badge">Building One by One</span>
          <h1 className="masters-title">{current.label} Master</h1>
          <p className="masters-subtitle" style={{ maxWidth: 520, margin: '8px auto 0' }}>
            {current.summary} Ready to implement next once Category Master is reviewed.
          </p>
        </div>
      )}
    </div>
  );
}
