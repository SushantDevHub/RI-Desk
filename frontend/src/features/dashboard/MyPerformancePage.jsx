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
import '../../styles/MyPerformancePage.css';

const PRIORITY_COLORS = {
  high: '#f97367',
  medium: '#f5ad45',
  low: '#5bc6a5',
};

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
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  return match ? `Week ${Number(match[2])}, ${match[1]}` : value;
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

function MetricCard({ label, value, note, tone }) {
  return (
    <div className={`db-stat-card my-performance-metric is-${tone}`}>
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
  const [period, setPeriod] = useState('monthly');
  const [month, setMonth] = useState(currentMonth);
  const [week, setWeek] = useState(currentWeek);
  const [year, setYear] = useState(currentYear);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [highlightedPriority, setHighlightedPriority] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadPerformance() {
      setLoading(true);
      setError('');
      try {
        const query = new URLSearchParams({ period });
        if (period === 'monthly') {
          const [monthYear, monthNumber] = month.split('-');
          query.set('year', monthYear);
          query.set('month', String(Number(monthNumber)));
        } else if (period === 'weekly') {
          const match = /^(\d{4})-W(\d{2})$/.exec(week);
          if (!match) throw new Error('Choose a valid week.');
          query.set('year', match[1]);
          query.set('week', String(Number(match[2])));
        } else {
          query.set('year', year);
        }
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

  function togglePriorityHighlight(entry) {
    const priority = entry?.priority || entry?.payload?.priority;
    if (priority) {
      setHighlightedPriority((current) => current === priority ? '' : priority);
    }
  }

  function resetAnalyticsFilters() {
    setPeriod('monthly');
    setMonth(currentMonth);
    setWeek(currentWeek);
    setYear(currentYear);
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
            <select
              className="analytics-filter-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              aria-label="Performance period"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          {period === 'monthly' ? (
            <label>
              <span>Month</span>
              <input
                type="month"
                className="analytics-filter-range"
                value={month}
                max={currentMonth}
                onChange={(event) => setMonth(event.target.value || currentMonth)}
                aria-label="Performance month"
              />
            </label>
          ) : period === 'weekly' ? (
            <label>
              <span>Week</span>
              <input
                type="week"
                className="analytics-filter-range"
                value={week}
                max={currentWeek}
                onChange={(event) => setWeek(event.target.value || currentWeek)}
                aria-label="Performance week"
              />
            </label>
          ) : (
            <label>
              <span>Year</span>
              <select
                className="analytics-filter-range"
                value={year}
                onChange={(event) => setYear(event.target.value)}
                aria-label="Performance year"
              >
                {yearOptions.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </label>
          )}
          {(period !== 'monthly' || month !== currentMonth) && (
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
          <strong>{period === 'monthly'
            ? new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
            : period === 'weekly'
              ? formatWeekLabel(week)
            : selectedYear}
          </strong>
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
            <MetricCard label="Resolved" value={summary.resolved ?? '—'} note="Closed during this period" tone="green" />
            </dl>
          </section>

          <section className="my-performance-charts" aria-label="Resolution analytics">
            <article className="my-performance-panel my-performance-trend-panel">
              <div className="my-performance-panel-heading">
                <div><span className="my-performance-section-kicker">YEAR OVERVIEW</span><h2>Monthly resolution trend</h2></div>
                <span className="my-performance-chart-period">{selectedYear}</span>
              </div>
              <div className="my-performance-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report?.monthlyResolutionTrend || []} margin={{ top: 12, right: 10, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#edf0f5" />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#8b94a5', fontSize: 11 }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#8b94a5', fontSize: 11 }} />
                    <Tooltip content={<PerformanceTooltip />} cursor={false} />
                    <Bar dataKey="totalTickets" fill="#73c9af" radius={[5, 5, 0, 0]} maxBarSize={28} />
                  </BarChart>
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
                    <PieChart>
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
    </main>
  );
}
