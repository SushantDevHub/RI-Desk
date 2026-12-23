import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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
import { getPaginationSlice } from '../../components/paginationUtils.js';
import { openInputCalendarPicker } from '../../utils/formNavigation.js';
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
const ANALYTICS_TABLE_PAGE_SIZE = 10;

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
  const weekNumber = Math.ceil(
    (((thursday.getTime() - yearStart) / 86400000) + 1) / 7
  );
  return `${thursday.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

function getCurrentWeek() {
  return getIsoWeek(new Date());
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

function WeeklyChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="client-analytics-weekly-tooltip">
      <span>{label}</span>
      <strong>{payload[0].value} tickets</strong>
    </div>
  );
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

function buildClientAnalyticsQuery({ period, month, week, year, currentMonth, currentWeek }) {
  const query = new URLSearchParams({ period });
  if (period === 'monthly') {
    query.set('month', /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : currentMonth);
  } else if (period === 'weekly') {
    query.set('week', /^(\d{4})-W(\d{2})$/.test(week) ? week : currentWeek);
  } else {
    query.set('year', year);
  }
  return query;
}

function formatClientPeriodLabel({ period, year, month, week, fallback = '' }) {
  if (period === 'monthly' && month) {
    return new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  if (period === 'weekly' && week) {
    return formatWeekLabel(week);
  }
  return String(year || fallback || '');
}

export default function ClientAnalyticsPage({ showPageTitle = true } = {}) {
  const currentMonth = getCurrentMonth();
  const currentWeek = getCurrentWeek();
  const currentYear = String(new Date().getUTCFullYear());
  const [period, setPeriod] = useState('weekly');
  const [month, setMonth] = useState(currentMonth);
  const [week, setWeek] = useState(currentWeek);
  const [year, setYear] = useState(currentYear);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [highlightedClientKey, setHighlightedClientKey] = useState('');
  const [selectedClient, setSelectedClient] = useState(null);
  const [history, setHistory] = useState([]);
  const [historySummary, setHistorySummary] = useState(null);
  const [historyPeriodMeta, setHistoryPeriodMeta] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [clientsPage, setClientsPage] = useState(1);
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    setClientsPage(1);
  }, [period, month, week, year]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError('');
      try {
        const query = buildClientAnalyticsQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });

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
  }, [period, month, week, year]);

  const selectedClientKey = selectedClient?.clientKey || '';
  useEffect(() => {
    setClientsPage(1);
  }, [period, month, week, year]);

  useEffect(() => {
    if (!selectedClientKey) return undefined;

    const controller = new AbortController();
    let active = true;

    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const query = buildClientAnalyticsQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });
        query.set('page', String(historyPage));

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
                Number(data.summary?.totalTickets || 0) /
                  Number(data.pageSize || HISTORY_PAGE_SIZE)
              )
            );
          setHistoryTotalPages(computedPages);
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
  }, [selectedClientKey, historyPage, period, month, week, year]);

  const availableYears = report?.availableYears?.length
    ? report.availableYears
    : [new Date().getUTCFullYear()];
  const yearOptions = Array.from(
    new Set([currentYear, ...availableYears.map((availableYear) => String(availableYear))])
  ).sort((a, b) => Number(b) - Number(a));
  const periodLabel = formatClientPeriodLabel({ period, year, month, week, fallback: year });
  const displayedPeriod = report?.period || period;
  const displayedPeriodLabel = report
    ? formatClientPeriodLabel({
        period: report.period,
        year: report.year,
        month: report.month,
        week: report.week,
        fallback: periodLabel,
      })
    : periodLabel;
  const historyPeriodLabel = historyPeriodMeta
    ? formatClientPeriodLabel({
        period: historyPeriodMeta.period,
        year: historyPeriodMeta.year,
        month: historyPeriodMeta.month,
        week: historyPeriodMeta.week,
        fallback: displayedPeriodLabel,
      })
    : displayedPeriodLabel;
  const weeklyTicketTotal =
    report?.weeklyWaveChart?.reduce((total, day) => total + day.totalTickets, 0) || 0;
  const {
    safePage: safeClientsPage,
    totalPages: clientsTotalPages,
    pagedItems: paginatedClients,
  } = getPaginationSlice(report?.clients || [], clientsPage, ANALYTICS_TABLE_PAGE_SIZE);

  function resetHistoryState() {
    setHistory([]);
    setHistorySummary(null);
    setHistoryPeriodMeta(null);
    setHistoryPage(1);
    setHistoryTotalPages(1);
    setHistoryError('');
  }

  function openClientHistory(client) {
    if (!client?.clientKey) return;
    setHighlightedClientKey(client.clientKey);
    resetHistoryState();
    setSelectedClient(client);
  }

  function highlightClientFromChart(entry) {
    const client = entry?.payload || entry;
    if (client?.clientKey) setHighlightedClientKey(client.clientKey);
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

  function handleWeekChange(nextWeek) {
    resetHistoryState();
    setWeek(nextWeek || currentWeek);
  }

  function handleMonthChange(nextMonth) {
    resetHistoryState();
    setMonth(nextMonth || currentMonth);
  }

  function handleYearChange(nextYear) {
    resetHistoryState();
    setYear(nextYear);
  }

  return (
    <div className="client-analytics-page" aria-busy={loading}>
      <header className="client-analytics-header">
        <div>
          {showPageTitle ? (
            <h1>Client Analytics</h1>
          ) : null}
          <p>Top 10 clients and ticket volume overview</p>
        </div>
        <div className="client-analytics-filters">
          <label>
            <span>Period</span>
            <RoundedSelect
              className="analytics-filter-period"
              value={period}
              onChange={(event) => handlePeriodChange(event.target.value)}
              aria-label="Analytics period"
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
                aria-label="Analytics week"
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
                aria-label="Analytics month"
              />
            </label>
          ) : (
            <label>
              <span>Year</span>
              <RoundedSelect
                className="analytics-filter-range"
                value={year}
                onChange={(event) => handleYearChange(event.target.value)}
                aria-label="Analytics year"
              >
                {yearOptions.map((availableYear) => (
                  <option key={availableYear} value={availableYear}>
                    {availableYear}
                  </option>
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

          {displayedPeriod === 'weekly' ? (
            <div className="client-analytics-weekly">
              <section
                className="client-analytics-card client-analytics-weekly-chart-card"
                aria-labelledby="client-analytics-weekly-chart-title"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="client-analytics-weekly-chart-title">Weekly Ticket Trend</h2>
                    <p>Ticket volume · {displayedPeriodLabel}</p>
                  </div>
                  <div className="client-analytics-weekly-total">
                    <strong>{weeklyTicketTotal.toLocaleString()}</strong>
                    <span>tickets this week</span>
                  </div>
                </div>
                {report.weeklyWaveChart?.length ? (
                  <div className="client-analytics-chart client-analytics-weekly-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        accessibilityLayer={false}
                        data={report.weeklyWaveChart}
                        margin={{ top: 14, right: 16, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid
                          stroke="#edf1f4"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="day"
                          interval={0}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: '#64748b', fontSize: 12, fontWeight: 500 }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: '#8a929b', fontSize: 11.5 }}
                        />
                        <Tooltip
                          content={<WeeklyChartTooltip />}
                          cursor={false}
                        />
                        <Bar
                          dataKey="totalTickets"
                          name="Tickets"
                          fill="#16a34a"
                          activeBar={{ fill: '#15803d' }}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={44}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={420}
                          animationEasing="ease-out"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="client-analytics-empty">
                    Chart data will appear when tickets are available.
                  </div>
                )}
              </section>

              <section
                className="client-analytics-card client-analytics-weekly-leaderboard"
                aria-labelledby="client-analytics-weekly-top"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="client-analytics-weekly-top">Top Clients</h2>
                    <p>Top 10 by ticket count · {displayedPeriodLabel}</p>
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
                          {client.clientCode ? (
                            <span
                              style={{
                                marginLeft: 6,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: '#eef2ff',
                                color: '#3730a3',
                                fontSize: '10.5px',
                                fontWeight: 700,
                              }}
                            >
                              {client.clientCode}
                            </span>
                          ) : null}
                        </button>
                        <strong>{client.totalTickets}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="client-analytics-empty">
                    No client tickets were created in this week.
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="client-analytics-overview">
              <section
                className="client-analytics-card"
                aria-labelledby="client-analytics-leaderboard"
              >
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
                          {client.clientCode ? (
                            <span
                              style={{
                                marginLeft: 6,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background: '#eef2ff',
                                color: '#3730a3',
                                fontSize: '10.5px',
                                fontWeight: 700,
                              }}
                            >
                              {client.clientCode}
                            </span>
                          ) : null}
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

              <section
                className="client-analytics-card"
                aria-labelledby="client-analytics-chart-title"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="client-analytics-chart-title">
                      {displayedPeriod === 'monthly'
                        ? 'Monthly Ticket Counts'
                        : 'Yearly Ticket Share'}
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
                            shape={
                              <SelectablePieSector
                                highlightedClientKey={highlightedClientKey}
                              />
                            }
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
                          shape={
                            <SelectablePieSector
                              highlightedClientKey={highlightedClientKey}
                            />
                          }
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
          )}

          {displayedPeriod !== 'weekly' && (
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
                <>
                <div className="client-analytics-table-wrap">
                  <table className="client-analytics-table">
                    <thead>
                      <tr>
                        <th scope="col">Client Code</th>
                        <th scope="col">Name</th>
                        <th scope="col">Mobile</th>
                        <th scope="col">Account Status</th>
                        <th scope="col">Total Tickets</th>
                        <th scope="col">Open Tickets</th>
                        <th scope="col">Resolved Tickets</th>
                        <th scope="col">Average Tickets Per Month</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedClients.map((client) => {
                        const isInactive =
                          String(client.status || 'active').toLowerCase() === 'inactive';
                        return (
                          <tr
                            key={client.clientKey}
                            className={
                              highlightedClientKey === client.clientKey ? 'is-highlighted' : ''
                            }
                          >
                            <td>{client.clientCode || '—'}</td>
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
                            <td>
                              <span
                                className={`client-analytics-status ${
                                  isInactive ? 'is-inactive' : 'is-active'
                                }`}
                              >
                                {isInactive ? 'inactive' : 'active'}
                              </span>
                            </td>
                            <td>{client.totalTickets}</td>
                            <td>{client.openTickets}</td>
                            <td>{client.resolvedTickets}</td>
                            <td>{client.averageTicketsPerMonth.toFixed(2)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={safeClientsPage}
                  totalPages={clientsTotalPages}
                  onPageChange={setClientsPage}
                  alwaysShow={true}
                />
              </>
              ) : (
                <div className="client-analytics-empty">
                  No client ticket activity was found for this period.
                </div>
              )}
            </section>
          )}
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
                <h2 id="client-analytics-history-title">
                  {selectedClient.name}
                  {selectedClient.clientCode ? ` (${selectedClient.clientCode})` : ''}
                </h2>
                <p>
                  {historyPeriodLabel} · Ticket history
                  {selectedClient.mobile ? ` · ${selectedClient.mobile}` : ''}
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

            {historySummary && (
              <div className="client-analytics-history-overview">
                <div className="client-analytics-history-stats">
                  <div className="client-analytics-history-stat">
                    <span>Total ({historyPeriodLabel})</span>
                    <strong>{historySummary.totalTickets}</strong>
                  </div>
                  <div className="client-analytics-history-stat">
                    <span>Open ({historyPeriodLabel})</span>
                    <strong>{historySummary.openTickets}</strong>
                  </div>
                  <div className="client-analytics-history-stat">
                    <span>Resolved ({historyPeriodLabel})</span>
                    <strong>{historySummary.resolvedTickets}</strong>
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
              <div className="client-analytics-empty">
                No ticket history found for {historyPeriodLabel}.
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
    </div>
  );
}
