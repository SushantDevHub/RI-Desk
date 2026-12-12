import { useEffect, useState } from 'react';
import {
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
} from 'recharts';
import { API_BASE } from '../../config/api.js';
import { getToken } from '../auth/authApi.js';
import '../../styles/ClientAnalyticsPage.css';

const CHART_COLORS = [
  '#4f46e5',
  '#0891b2',
  '#059669',
  '#d97706',
  '#db2777',
  '#7c3aed',
  '#0284c7',
  '#65a30d',
  '#ea580c',
  '#e11d48',
];
const HISTORY_PAGE_SIZE = 50;

function getCurrentMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusClass(status) {
  return String(status || 'open')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function SelectablePieSector({ highlightedClientKey, midAngle, payload, ...sectorProps }) {
  const isSelected = payload?.clientKey === highlightedClientKey;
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

export default function ClientAnalyticsPage() {
  const [period, setPeriod] = useState('monthly');
  const [month, setMonth] = useState(getCurrentMonth);
  const [year, setYear] = useState(String(new Date().getUTCFullYear()));
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [highlightedClientKey, setHighlightedClientKey] = useState('');
  const [selectedClient, setSelectedClient] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError('');
      try {
        const query = new URLSearchParams({ period });
        if (period === 'monthly') query.set('month', month);
        else query.set('year', year);

        const response = await fetch(
          `${API_BASE}/client-analytics/clients?${query.toString()}`,
          {
            headers: { Authorization: `Bearer ${getToken()}` },
            signal: controller.signal,
          }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load client analytics.');
        }
        if (active) setReport(data);
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setError(loadError.message || 'Failed to load client analytics.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAnalytics();
    return () => {
      active = false;
      controller.abort();
    };
  }, [period, month, year]);

  const selectedClientKey = selectedClient?.clientKey || '';
  useEffect(() => {
    if (!selectedClientKey) return undefined;

    const controller = new AbortController();
    let active = true;

    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const query = new URLSearchParams({ page: String(historyPage) });
        const response = await fetch(
          `${API_BASE}/client-analytics/clients/${encodeURIComponent(selectedClientKey)}/tickets?${query.toString()}`,
          {
            headers: { Authorization: `Bearer ${getToken()}` },
            signal: controller.signal,
          }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load ticket history.');
        }
        if (active) {
          setHistory((previous) =>
            historyPage === 1 ? data.tickets || [] : [...previous, ...(data.tickets || [])]
          );
          setHistoryHasMore(Boolean(data.hasMore));
        }
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setHistoryError(loadError.message || 'Failed to load ticket history.');
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    }

    loadHistory();
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedClientKey, historyPage]);

  const availableYears = report?.availableYears?.length
    ? report.availableYears
    : [new Date().getUTCFullYear()];
  const periodLabel =
    period === 'monthly'
      ? new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
        })
      : year;
  const displayedPeriod = report?.period || period;
  const displayedPeriodLabel =
    report?.period === 'monthly' && report.month
      ? new Date(`${report.month}-01T00:00:00`).toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
        })
      : String(report?.year || periodLabel);

  function openClientHistory(client) {
    setHistory([]);
    setHistoryPage(1);
    setHistoryHasMore(false);
    setHistoryError('');
    setSelectedClient(client);
  }

  function highlightClientFromChart(entry) {
    const client = entry?.payload || entry;
    if (client?.clientKey) setHighlightedClientKey(client.clientKey);
  }

  return (
    <div className="client-analytics-page" aria-busy={loading}>
      <header className="client-analytics-header">
        <div>
          <h1>Client Analytics</h1>
        </div>
        <div className="client-analytics-filters">
          <label>
            <span>Period</span>
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              aria-label="Analytics period"
            >
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          {period === 'monthly' ? (
            <label>
              <span>Month</span>
              <input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                aria-label="Analytics month"
              />
            </label>
          ) : (
            <label>
              <span>Year</span>
              <select
                value={year}
                onChange={(event) => setYear(event.target.value)}
                aria-label="Analytics year"
              >
                {availableYears.map((availableYear) => (
                  <option key={availableYear} value={availableYear}>
                    {availableYear}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>

      {error && (
        <div className="client-analytics-alert" role="alert">
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="client-analytics-state" role="status">
          Loading client analytics for {periodLabel}…
        </div>
      ) : error ? null : report ? (
        <>
          {loading && (
            <div className="client-analytics-refreshing" role="status">
              Updating analytics for {periodLabel}…
            </div>
          )}

          <div className="client-analytics-overview">
            <section className="client-analytics-card" aria-labelledby="client-analytics-leaderboard">
              <div className="client-analytics-card-heading">
                <div>
                  <h2 id="client-analytics-leaderboard">Top 10 Clients</h2>
                </div>
              </div>
              {report.leaderboard.length ? (
                <ol className="client-analytics-leaderboard">
                  {report.leaderboard.map((client, index) => (
                    <li
                      key={client.clientKey}
                      className={
                        highlightedClientKey === client.clientKey ? 'is-highlighted' : ''
                      }
                    >
                      <span className="client-analytics-rank">{index + 1}</span>
                      <button
                        type="button"
                        className="client-analytics-client-link"
                        onClick={() => openClientHistory(client)}
                      >
                        {client.name}
                      </button>
                      <strong>{client.totalTickets}</strong>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="client-analytics-empty">
                  No client tickets were created in this period.
                </div>
              )}
            </section>

            <section className="client-analytics-card" aria-labelledby="client-analytics-chart-title">
              <div className="client-analytics-card-heading">
                <div>
                  <h2 id="client-analytics-chart-title">
                    {displayedPeriod === 'monthly' ? 'Monthly Ticket Counts' : 'Yearly Ticket Share'}
                  </h2>
                  <p>
                    {displayedPeriod === 'monthly'
                      ? 'Top clients by ticket count · click a slice to highlight'
                      : 'Click a slice to highlight a client in the selected year'}
                  </p>
                </div>
              </div>
              {displayedPeriod === 'monthly' ? (
                report.monthlyBarChart.length ? (
                  <div className="client-analytics-chart client-analytics-donut-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart accessibilityLayer={false}>
                        <Pie
                          data={report.monthlyBarChart}
                          dataKey="totalTickets"
                          nameKey="name"
                          onClick={highlightClientFromChart}
                          shape={<SelectablePieSector highlightedClientKey={highlightedClientKey} />}
                          innerRadius="55%"
                          outerRadius="78%"
                          paddingAngle={2}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={420}
                          animationEasing="ease-out"
                        >
                          {report.monthlyBarChart.map((client, index) => (
                            <Cell
                              key={client.clientKey}
                              fill={CHART_COLORS[index % CHART_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value) => [value, 'Tickets']} />
                        <Legend
                          layout="vertical"
                          align="right"
                          verticalAlign="middle"
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="client-analytics-empty">
                    Chart data will appear when tickets are available.
                  </div>
                )
              ) : report.leaderboard.length ? (
                <div className="client-analytics-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart accessibilityLayer={false}>
                      <Pie
                        data={report.leaderboard}
                        dataKey="totalTickets"
                        nameKey="name"
                        onClick={highlightClientFromChart}
                        shape={<SelectablePieSector highlightedClientKey={highlightedClientKey} />}
                        outerRadius="78%"
                        paddingAngle={1}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={420}
                        animationEasing="ease-out"
                      >
                        {report.leaderboard.map((client, index) => (
                          <Cell
                            key={client.clientKey}
                            fill={CHART_COLORS[index % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value) => [value, 'Tickets']} />
                      <Legend
                        layout="vertical"
                        align="right"
                        verticalAlign="middle"
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="client-analytics-empty">
                  Chart data will appear when tickets are available.
                </div>
              )}
            </section>
          </div>

          <section className="client-analytics-card client-analytics-table-card">
            <div className="client-analytics-card-heading">
              <div>
                <h2>Client-wise Ticket Details</h2>
              </div>
              <span className="client-analytics-record-count">
                {report.clients.length} client{report.clients.length === 1 ? '' : 's'}
              </span>
            </div>
            {report.clients.length ? (
              <div className="client-analytics-table-wrap">
                <table className="client-analytics-table">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Mobile</th>
                      <th scope="col">Total Tickets</th>
                      <th scope="col">Open Tickets</th>
                      <th scope="col">Resolved Tickets</th>
                      <th scope="col">Average Tickets Per Month</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.clients.map((client) => (
                      <tr
                        key={client.clientKey}
                        className={
                          highlightedClientKey === client.clientKey ? 'is-highlighted' : ''
                        }
                      >
                        <td>
                          <button
                            type="button"
                            className="client-analytics-client-link"
                            onClick={() => openClientHistory(client)}
                          >
                            {client.name}
                          </button>
                        </td>
                        <td>{client.mobile || '—'}</td>
                        <td>{client.totalTickets}</td>
                        <td>{client.openTickets}</td>
                        <td>{client.resolvedTickets}</td>
                        <td>{client.averageTicketsPerMonth.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="client-analytics-empty">
                No client ticket activity was found for this period.
              </div>
            )}
          </section>
        </>
      ) : null}

      {selectedClient && (
        <div
          className="client-analytics-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedClient(null);
          }}
        >
          <section
            className="client-analytics-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-analytics-history-title"
          >
            <header className="client-analytics-history-header">
              <div>
                <h2 id="client-analytics-history-title">{selectedClient.name}</h2>
                <p>
                  Ticket history{selectedClient.mobile ? ` · ${selectedClient.mobile}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="client-analytics-modal-close"
                onClick={() => setSelectedClient(null)}
                aria-label="Close client ticket history"
              >
                ×
              </button>
            </header>

            {historyError && (
              <div className="client-analytics-alert" role="alert">
                {historyError}
              </div>
            )}

            {history.length ? (
              <div className="client-analytics-history-list">
                {history.map((ticket) => (
                  <article className="client-analytics-history-item" key={ticket.id}>
                    <div className="client-analytics-history-main">
                      <strong>#{ticket.id}</strong>
                      <span>{ticket.subject || 'No subject'}</span>
                    </div>
                    <div className="client-analytics-history-meta">
                      <span
                        className={`client-analytics-status is-${getStatusClass(ticket.status)}`}
                      >
                        {ticket.status}
                      </span>
                      <span>{formatDate(ticket.createdAt)}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : historyLoading ? (
              <div className="client-analytics-state" role="status">
                Loading ticket history…
              </div>
            ) : (
              <div className="client-analytics-empty">No ticket history found.</div>
            )}

            {(historyHasMore || historyError) && (
              <div className="client-analytics-history-footer">
                <button
                  type="button"
                  className="client-analytics-secondary-button"
                  onClick={() =>
                    setHistoryPage((current) => current + (historyError ? 0 : 1))
                  }
                  disabled={historyLoading}
                >
                  {historyLoading
                    ? 'Loading…'
                    : historyError
                      ? 'Retry loading tickets'
                      : `Load older tickets (${HISTORY_PAGE_SIZE})`}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
