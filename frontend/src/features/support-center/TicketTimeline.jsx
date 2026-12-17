const DEFAULT_FIVE_STAGES = [
  { key: 'raised', step: 1, label: 'Ticket Raised', state: 'completed', timestamp: null },
  { key: 'assigned', step: 2, label: 'Assigned to Employee', state: 'current', timestamp: null },
  { key: 'investigation', step: 3, label: 'Under Investigation', state: 'pending', timestamp: null },
  { key: 'resolution', step: 4, label: 'Resolution', state: 'pending', timestamp: null },
  { key: 'closed', step: 5, label: 'Ticket Closed', state: 'pending', timestamp: null },
];

const BOILERPLATE_DETAILS = new Set([
  'support ticket registered',
  'waiting for support specialist assignment',
  'begins once assigned to an employee',
  'awaiting resolution from support team',
  'pending final closure',
]);

function formatTimelineDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCleanStageMeta(stage) {
  if (!stage) return '';
  const raw = String(stage.detail || '').trim();
  if (!raw || BOILERPLATE_DETAILS.has(raw.toLowerCase())) return '';
  if (stage.state === 'pending') return '';
  return raw;
}

function StageMarkerIcon({ state, step }) {
  if (state === 'completed') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    );
  }
  if (state === 'current') {
    return <span className="sc-stage-pulse-dot" aria-hidden="true" />;
  }
  return <span>{step}</span>;
}

export default function TicketTimeline({ timeline }) {
  const stages =
    Array.isArray(timeline) && timeline.length === 5 ? timeline : DEFAULT_FIVE_STAGES;
  const completedCount = stages.filter((s) => s.state === 'completed').length;

  return (
    <div className="sc-card sc-timeline-card" role="region" aria-label="Ticket Progress Timeline">
      <div className="sc-timeline-head">
        <h4 className="sc-section-title">Progress</h4>
        <span className="sc-pill sc-pill-indigo">{completedCount} / 5</span>
      </div>

      <ol className="sc-timeline-list">
        {stages.map((stage, idx) => {
          const stateClass =
            stage.state === 'completed'
              ? 'is-completed'
              : stage.state === 'current'
              ? 'is-current'
              : 'is-pending';
          const formattedTime = formatTimelineDate(stage.timestamp);
          const cleanDetail = getCleanStageMeta(stage);
          const isLast = idx === stages.length - 1;

          return (
            <li
              key={stage.key || idx}
              className={`sc-timeline-step ${stateClass}`}
              style={{ '--stage-index': idx }}
            >
              <div className="sc-stage-rail">
                <div className="sc-stage-node" aria-hidden="true">
                  <StageMarkerIcon state={stage.state} step={stage.step || idx + 1} />
                </div>
                {!isLast && <div className="sc-stage-connector" aria-hidden="true" />}
              </div>

              <div className="sc-stage-body">
                <span className="sc-stage-label">{stage.label}</span>
                {cleanDetail && <span className="sc-stage-detail">{cleanDetail}</span>}
                {formattedTime && <span className="sc-stage-time">{formattedTime}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
