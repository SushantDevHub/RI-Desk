import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API_BASE } from '../../config/api.js';
import { getToken } from '../auth/authApi.js';
import TablePagination from '../../components/TablePagination.jsx';
import { openInputCalendarPicker } from '../../utils/formNavigation.js';
import '../../styles/ClientAnalyticsPage.css';
import '../../styles/MyPerformancePage.css';

const PRIORITY_COLORS = {
  high: '#f97367',
  medium: '#f5ad45',
  low: '#5bc6a5',
};
const HISTORY_PAGE_SIZE = 50;

function getCurrentMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getIsoWeek(value) {
  const thursday = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  );
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const weekNumber = Math.ceil(((thursday.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

function formatWeekLabel(value) {
  const match = /^(\d{4})-W(\d{2})$/.exec(String(value || ''));
  if (!match) return String(value || '');

  const year = Number(match[1]);
  const weekNumber = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const mondayOffset = (jan4.getUTCDay() + 6) % 7;
  const start = new Date(Date.UTC(year, 0, 4 - mondayOffset + (weekNumber - 1) * 7));
  const end = new Date(start.getTime() + 6 * 86400000);
  const options = { day: 'numeric', month: 'short', timeZone: 'UTC' };
  return `${start.toLocaleDateString('en-IN', options)} – ${end.toLocaleDateString('en-IN', options)}`;
}

function buildMyPerformanceQuery({ period, month, week, year, currentMonth, currentWeek }) {
  const query = new URLSearchParams({ period });
  if (period === 'monthly') {
    const validMonth = /^\d{4}-\d{2}$/.test(month) ? month : currentMonth;
    const [monthYear, monthNumber] = validMonth.split('-');
    query.set('year', monthYear);
    query.set('month', String(Number(monthNumber)));
  } else if (period === 'weekly') {
    const validWeek = /^(\d{4})-W(\d{2})$/.test(week) ? week : currentWeek;
    const match = /^(\d{4})-W(\d{2})$/.exec(validWeek);
    if (!match) throw new Error('Choose a valid week.');
    query.set('year', match[1]);
    query.set('week', String(Number(match[2])));
  } else {
    query.set('year', year);
  }
  return query;
}

function formatMyPerformancePeriodLabel({ period, year, month, week }) {
  if (period === 'monthly' && month) {
    const normalizedMonth = String(month).includes('-')
      ? `${month}-01T00:00:00.000Z`
      : new Date(Date.UTC(Number(year), Number(month) - 1, 1)).toISOString();
    return new Date(normalizedMonth).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  if (period === 'weekly' && week) {
    const weekString = String(week).includes('-W')
      ? String(week)
      : `${year}-W${String(week).padStart(2, '0')}`;
    return formatWeekLabel(weekString);
  }
  return String(year);
}

function formatActivityDate(value) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function PerformanceTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="my-performance-tooltip">
      <span>{label}</span>
      <strong>{payload[0].value} resolved {payload[0].value === 1 ? 'ticket' : 'tickets'}</strong>
    </div>
  );
}

function SelectablePrioritySector({ highlightedPriority, midAngle, payload, ...sectorProps }) {
  const isSelected = payload?.priority === highlightedPriority;
  const angle = (-(Number(midAngle) || 0) * Math.PI) / 180;
  const offset = isSelected ? 7 : 0;

  return (
    <Sector
      {...sectorProps}
      stroke="#ffffff"
      strokeWidth={1}
      style={{
        ...sectorProps.style,
        transform: `translate(${Math.cos(angle) * offset}px, ${Math.sin(angle) * offset}px)`,
        transition: 'transform 180ms ease-out',
      }}
    />
  );
}

function MetricCard({ label, value, note, tone, onClick }) {
  const interactive = typeof onClick === 'function';
  return (
    <div
      className={`db-stat-card my-performance-metric is-${tone}${
        interactive ? ' db-stat-card-clickable is-interactive' : ''
      }`}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? onClick : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <dt className="db-stat-label">{label}</dt>
      <dd className="db-stat-num">
        <span>{value}</span>
        <small className="my-performance-metric-note">{note}</small>
      </dd>
    </div>
  );
}

export default function MyPerformancePage({ user }) {
  const currentMonth = getCurrentMonth();
  const currentWeek = getIsoWeek(new Date());
  const currentYear = String(new Date().getUTCFullYear());
  const [period, setPeriod] = useState('weekly');
  const [month, setMonth] = useState(currentMonth);
  const [week, setWeek] = useState(currentWeek);
  const [year, setYear] = useState(currentYear);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [highlightedPriority, setHighlightedPriority] = useState('');
  const [activityHover, setActivityHover] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [historySummary, setHistorySummary] = useState(null);
  const [historyPeriodMeta, setHistoryPeriodMeta] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    setActivityHover(null);
  }, [report?.recentActivity]);

  useEffect(() => {
    const clearHover = () => setActivityHover(null);
    window.addEventListener('resize', clearHover);
    return () => window.removeEventListener('resize', clearHover);
  }, []);

  function moveActivityHoverTo(item) {
    if (!item) return;
    const top = item.offsetTop;
    const height = item.offsetHeight;
    setActivityHover((prev) =>
      prev && prev.top === top && prev.height === height
        ? prev
        : { top, height, instant: prev === null }
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadPerformance() {
      setLoading(true);
      setError('');
      try {
        const query = buildMyPerformanceQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });
        const response = await fetch(`${API_BASE}/my-performance?${query}`, {
          headers: { Authorization: `Bearer ${getToken()}` },
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Failed to load My Performance.');
        if (active) setReport(data);
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setError(loadError.message || 'Failed to load My Performance.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadPerformance();
    return () => {
      active = false;
      controller.abort();
    };
  }, [period, month, week, year, refreshKey]);

  useEffect(() => {
    if (!historyOpen) return undefined;

    const controller = new AbortController();
    let active = true;

    async function loadResolvedHistory() {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const query = buildMyPerformanceQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });
        query.set('page', String(historyPage));

        const response = await fetch(`${API_BASE}/my-performance/tickets?${query.toString()}`, {
          headers: { Authorization: `Bearer ${getToken()}` },
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Failed to load resolved ticket history.');
        if (active) {
          setHistory(Array.isArray(data.tickets) ? data.tickets : []);
          setHistorySummary(data.summary || null);
          setHistoryPeriodMeta({
            period: data.period || period,
            year: data.year,
            month: data.month,
            week: data.week,
          });
          const computedPages =
            Number(data.totalPages) ||
            Math.max(
              1,
              Math.ceil(
                Number(data.summary?.totalResolvedTickets || 0) /
                  Number(data.pageSize || HISTORY_PAGE_SIZE)
              )
            );
          setHistoryTotalPages(computedPages);
        }
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setHistoryError(loadError.message || 'Failed to load resolved ticket history.');
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    }

    loadResolvedHistory();
    return () => {
      active = false;
      controller.abort();
    };
  }, [historyOpen, historyPage, period, month, week, year, refreshKey]);

  const summary = report?.summary || {};
  const yearOptions = Array.from(
    new Set([
      currentYear,
      ...(report?.availableYears || []).map((availableYear) => String(availableYear)),
    ])
  ).sort((a, b) => Number(b) - Number(a));
  const selectedYear = period === 'monthly'
    ? month.slice(0, 4)
    : period === 'weekly'
      ? week.slice(0, 4)
      : year;
  const activePeriodLabel = formatMyPerformancePeriodLabel({
    period,
    year: selectedYear,
    month,
    week,
  });
  const historyPeriodLabel = historyPeriodMeta
    ? formatMyPerformancePeriodLabel(historyPeriodMeta)
    : activePeriodLabel;

  function togglePriorityHighlight(entry) {
    const priority = entry?.priority || entry?.payload?.priority;
    if (priority) {
      setHighlightedPriority((current) => current === priority ? '' : priority);
    }
  }

  function resetHistoryState() {
    setHistory([]);
    setHistorySummary(null);
    setHistoryPeriodMeta(null);
    setHistoryPage(1);
    setHistoryTotalPages(1);
    setHistoryError('');
  }

  function openResolvedHistory() {
    resetHistoryState();
    setHistoryOpen(true);
  }

  function resetAnalyticsFilters() {
    resetHistoryState();
    setPeriod('weekly');
    setMonth(currentMonth);
    setWeek(currentWeek);
    setYear(currentYear);
  }

  function handlePeriodChange(nextPeriod) {
    resetHistoryState();
    setPeriod(nextPeriod);
  }

  function handleMonthChange(nextMonth) {
    resetHistoryState();
    setMonth(nextMonth || currentMonth);
  }

  function handleWeekChange(nextWeek) {
    resetHistoryState();
    setWeek(nextWeek || currentWeek);
  }

  function handleYearChange(nextYear) {
    resetHistoryState();
    setYear(nextYear);
  }

  return (
    <main className="my-performance-page" aria-busy={loading}>
      <header className="my-performance-header">
        <div className="my-performance-title">
          <div className="my-performance-eyebrow"><span /> MY ANALYTICS</div>
          <p>Hi{user?.name ? `, ${user.name.split(' ')[0]}` : ''}. Here’s your ticket performance at a glance.</p>
        </div>
        <div className="my-performance-filters" aria-label="Performance filters">
          <label>
            <span>View</span>
            <RoundedSelect
              className="analytics-filter-period"
              value={period}
              onChange={(event) => handlePeriodChange(event.target.value)}
              aria-label="Performance period"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </RoundedSelect>
          </label>
          {period === 'weekly' ? (
            <label>
              <span>Week</span>
              <input
                type="week"
                className="analytics-filter-range"
                value={week}
                onClick={openInputCalendarPicker}
                onChange={(event) => handleWeekChange(event.target.value)}
                aria-label="Performance week"
              />
            </label>
          ) : period === 'monthly' ? (
            <label>
              <span>Month</span>
              <input
                type="month"
                className="analytics-filter-range"
                value={month}
                onClick={openInputCalendarPicker}
                onChange={(event) => handleMonthChange(event.target.value)}
                aria-label="Performance month"
              />
            </label>
          ) : (
            <label>
              <span>Year</span>
              <RoundedSelect
                className="analytics-filter-range"
                value={year}
                onChange={(event) => handleYearChange(event.target.value)}
                aria-label="Performance year"
              >
                {yearOptions.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </RoundedSelect>
            </label>
          )}
          {(period !== 'weekly' || week !== currentWeek) && (
            <button
              type="button"
              className="analytics-filter-clear"
              onClick={resetAnalyticsFilters}
              aria-label="Reset analytics filters"
            >
              Clear
            </button>
          )}
        </div>
      </header>

      <section className="my-performance-period" aria-live="polite">
        <span className="my-performance-period-mark" aria-hidden="true">↗</span>
        <div>
          <strong>{activePeriodLabel}</strong>
          <span>Your personal performance snapshot</span>
        </div>
        {loading ? <span className="my-performance-sync">Updating</span> : null}
      </section>

      {error ? (
        <div className="my-performance-error" role="alert">
          <div><strong>We couldn’t load your performance.</strong><span>{error}</span></div>
          <button type="button" onClick={() => setRefreshKey((key) => key + 1)}>Try again</button>
        </div>
      ) : (
        <>
          <section className="my-performance-kpi-section" aria-label="Ticket performance metrics">
            <dl className="db-stat-grid my-performance-kpis">
            <MetricCard label="Assigned tickets" value={summary.totalAssigned ?? '—'} note="In this period" tone="blue" />
            <MetricCard label="Open" value={summary.open ?? '—'} note="Awaiting action" tone="amber" />
            <MetricCard label="In progress" value={summary.inProgress ?? '—'} note="Being worked on" tone="violet" />
            <MetricCard
              label="Resolved"
              value={summary.resolved ?? '—'}
              note="Click to view period history"
              tone="green"
              onClick={openResolvedHistory}
            />
            </dl>
          </section>

          <section className="my-performance-charts" aria-label="Resolution analytics">
            <article className="my-performance-panel my-performance-trend-panel">
              <div className="my-performance-panel-heading">
                {period === 'weekly' ? (
                  <>
                    <div><span className="my-performance-section-kicker">WEEK OVERVIEW</span><h2>Weekly resolution trend</h2></div>
                    <span className="my-performance-chart-period">{activePeriodLabel}</span>
                  </>
                ) : (
                  <>
                    <div><span className="my-performance-section-kicker">YEAR OVERVIEW</span><h2>Monthly resolution trend</h2></div>
                    <span className="my-performance-chart-period">{selectedYear}</span>
                  </>
                )}
              </div>
              <div className="my-performance-chart">
                <ResponsiveContainer width="100%" height="100%">
                  {period === 'weekly' ? (
                    <BarChart accessibilityLayer={false} data={report?.weeklyResolutionTrend || []} margin={{ top: 12, right: 10, left: -12, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#edf0f5" />
                      <XAxis dataKey="day" interval={0} tickLine={false} axisLine={false} tick={{ fill: '#64748b', fontSize: 12, fontWeight: 500 }} />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#8b94a5', fontSize: 11 }} />
                      <Tooltip content={<PerformanceTooltip />} cursor={false} />
                      <Bar dataKey="totalTickets" fill="#16a34a" activeBar={{ fill: '#15803d' }} radius={[6, 6, 0, 0]} maxBarSize={44} />
                    </BarChart>
                  ) : (
                    <BarChart accessibilityLayer={false} data={report?.monthlyResolutionTrend || []} margin={{ top: 12, right: 10, left: -18, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#edf0f5" />
                      <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#8b94a5', fontSize: 11 }} />
                      <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#8b94a5', fontSize: 11 }} />
                      <Tooltip content={<PerformanceTooltip />} cursor={false} />
                      <Bar dataKey="totalTickets" fill="#73c9af" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </article>
          </section>

          <section className="my-performance-lower">
            <article className="my-performance-panel my-performance-priority-panel">
              <div className="my-performance-panel-heading">
                <div><span className="my-performance-section-kicker">WORKLOAD MIX</span><h2>Priority distribution</h2></div>
                <span className="my-performance-total-badge">{summary.totalAssigned || 0} total</span>
              </div>
              <div className="my-performance-priority-content">
                <div className="my-performance-donut">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart accessibilityLayer={false}>
                      <Pie
                        data={report?.priorityDistribution || []}
                        dataKey="totalTickets"
                        nameKey="priority"
                        innerRadius="65%"
                        outerRadius="88%"
                        paddingAngle={4}
                        stroke="none"
                        shape={(props) => (
                          <SelectablePrioritySector
                            {...props}
                            highlightedPriority={highlightedPriority}
                          />
                        )}
                        onClick={togglePriorityHighlight}
                      >
                        {(report?.priorityDistribution || []).map((entry) => (
                          <Cell
                            key={entry.priority}
                            fill={PRIORITY_COLORS[entry.priority] || '#94a3b8'}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="my-performance-donut-label"><strong>{summary.totalAssigned || 0}</strong><span>tickets</span></div>
                </div>
                <div className="my-performance-priority-legend">
                  {(report?.priorityDistribution || []).map((entry) => (
                    <div className="my-performance-priority-row" key={entry.priority}>
                      <span className={`my-performance-priority-dot is-${entry.priority}`} />
                      <span>{entry.priority.charAt(0).toUpperCase() + entry.priority.slice(1)}</span>
                      <strong>{entry.totalTickets}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className="my-performance-panel my-performance-activity-panel">
              <div className="my-performance-panel-heading">
                <div><span className="my-performance-section-kicker">LATEST UPDATES</span><h2>Recent ticket activity</h2></div>
                <span className="my-performance-total-badge">{report?.recentActivity?.length || 0} tickets</span>
              </div>
              {report?.recentActivity?.length ? (
                <div
                  className="my-performance-activity-list-wrap"
                  onMouseMove={(event) => {
                    const li = event.target?.closest?.('.my-performance-activity-list > li');
                    if (li && event.currentTarget.contains(li)) {
                      moveActivityHoverTo(li);
                    }
                  }}
                  onMouseLeave={() => setActivityHover(null)}
                  onTouchStart={(event) => {
                    const li = event.target?.closest?.('.my-performance-activity-list > li');
                    if (li && event.currentTarget.contains(li)) {
                      moveActivityHoverTo(li);
                    }
                  }}
                  onTouchMove={(event) => {
                    const touch = event.touches?.[0];
                    if (!touch) return;
                    const el = document.elementFromPoint(touch.clientX, touch.clientY);
                    const li = el && el.closest('.my-performance-activity-list > li');
                    if (li && event.currentTarget.contains(li)) {
                      moveActivityHoverTo(li);
                    }
                  }}
                  onTouchEnd={() => setActivityHover(null)}
                  onTouchCancel={() => setActivityHover(null)}
                >
                  <span
                    className={`my-performance-activity-highlighter${activityHover ? ' is-visible' : ''}${activityHover?.instant ? ' is-instant' : ''}`}
                    aria-hidden="true"
                    style={{
                      transform: `translateY(${activityHover ? activityHover.top : 0}px)`,
                      height: activityHover ? `${activityHover.height}px` : '0px',
                    }}
                  />
                  <ul className="my-performance-activity-list">
                    {report.recentActivity.map((ticket) => (
                      <li key={ticket.id}>
                        <span className={`my-performance-activity-icon is-${ticket.status}`} aria-hidden="true">
                          {ticket.status === 'resolved' ? '✓' : ticket.status === 'in-progress' ? '↗' : '•'}
                        </span>
                        <div className="my-performance-activity-copy">
                          <strong>{ticket.subject}</strong>
                          <span>{ticket.id} <i /> {formatActivityDate(ticket.updatedAt)}</span>
                        </div>
                        <span className={`my-performance-status is-${ticket.status}`}>
                          {ticket.status === 'in-progress' ? 'In progress' : ticket.status.charAt(0).toUpperCase() + ticket.status.slice(1)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="my-performance-empty">
                  <span aria-hidden="true">✦</span>
                  <strong>No ticket activity yet</strong>
                  <p>Your ticket updates will show here.</p>
                </div>
              )}
            </article>
          </section>
          <p className="my-performance-footnote">SLA achievement is measured against a 24-hour resolution target.</p>
        </>
      )}

      {historyOpen && (
        <div
          className="client-analytics-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistoryOpen(false);
          }}
        >
          <section
            className="client-analytics-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="my-performance-history-title"
          >
            <header className="client-analytics-history-header">
              <div>
                <h2 id="my-performance-history-title">{user?.name || 'My Resolved Tickets'}</h2>
                <p>{historyPeriodLabel} · Resolved ticket history</p>
              </div>
              <button
                type="button"
                className="client-analytics-modal-close"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close my resolved ticket history"
              >
                ×
              </button>
            </header>

            {historySummary && (
              <div className="client-analytics-history-overview">
                <div className="client-analytics-history-stats">
                  <div className="client-analytics-history-stat">
                    <span>Resolved ({historyPeriodLabel})</span>
                    <strong>{historySummary.totalResolvedTickets}</strong>
                  </div>
                  <div className="client-analytics-history-stat">
                    <span>Assigned ({historyPeriodLabel})</span>
                    <strong>{historySummary.totalAssignedTickets}</strong>
                  </div>
                  <div className="client-analytics-history-stat">
                    <span>Avg Resolution</span>
                    <strong>
                      {historySummary.avgResolutionHours !== null
                        ? `${historySummary.avgResolutionHours}h`
                        : '—'}
                    </strong>
                  </div>
                  <div className="client-analytics-history-stat">
                    <span>Priority (H / M / L)</span>
                    <strong>
                      {historySummary.priorityBreakdown?.high || 0} /{' '}
                      {historySummary.priorityBreakdown?.medium || 0} /{' '}
                      {historySummary.priorityBreakdown?.low || 0}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            {historyError && (
              <div className="client-analytics-alert" role="alert">
                {historyError}
              </div>
            )}

            {history.length ? (
              <div className="client-analytics-history-list">
                {history.map((ticket) => {
                  const clientDisplay = ticket.clientName || 'Unknown Client';
                  const companyLabel =
                    ticket.companyName &&
                    ticket.companyName.toLowerCase() !== clientDisplay.toLowerCase()
                      ? ` (${ticket.companyName})`
                      : '';
                  return (
                    <article className="client-analytics-history-item" key={ticket.id}>
                      <div className="client-analytics-history-main">
                        <strong>#{ticket.id}</strong>
                        <span>
                          {clientDisplay}
                          {companyLabel}
                        </span>
                      </div>
                      <div className="client-analytics-history-meta">
                        <span className="client-analytics-status is-resolved">
                          {ticket.status || 'resolved'}
                        </span>
                        <span>Resolved {formatActivityDate(ticket.resolvedAt)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : historyLoading ? (
              <div className="client-analytics-state" role="status">
                Loading resolved ticket history…
              </div>
            ) : (
              <div className="client-analytics-empty">
                No resolved ticket history found for {historyPeriodLabel}.
              </div>
            )}

            {historyTotalPages > 1 && (
              <TablePagination
                currentPage={historyPage}
                totalPages={historyTotalPages}
                onPageChange={setHistoryPage}
                compact={true}
              />
            )}
          </section>
        </div>
      )}
    </main>
  );
}
