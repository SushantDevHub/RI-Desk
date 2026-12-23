import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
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
  const weekNumber = Math.ceil((((thursday.getTime() - yearStart) / 86400000) + 1) / 7);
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

function WeeklyChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="client-analytics-weekly-tooltip">
      <span>{label}</span>
      <strong>{payload[0].value} resolved tickets</strong>
    </div>
  );
}

function SelectablePieSector({ highlightedEmployeeKey, midAngle, payload, ...sectorProps }) {
  const isSelected = payload?.employeeKey === highlightedEmployeeKey;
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

function getEmployeeStatusClass(status) {
  return String(status || 'active').toLowerCase() === 'inactive' ? 'is-inactive' : 'is-active';
}

function buildEmployeeAnalyticsQuery({ period, month, week, year, currentMonth, currentWeek }) {
  const query = new URLSearchParams({ period });
  if (period === 'monthly') {
    const validMonth = /^\d{4}-\d{2}$/.test(month) ? month : currentMonth;
    const [selectedYear, selectedMonth] = validMonth.split('-');
    query.set('year', selectedYear);
    query.set('month', String(Number(selectedMonth)));
  } else if (period === 'weekly') {
    const validWeek = /^(\d{4})-W(\d{2})$/.test(week) ? week : currentWeek;
    const match = /^(\d{4})-W(\d{2})$/.exec(validWeek);
    if (!match) {
      throw new Error('Choose a valid week.');
    }
    query.set('year', match[1]);
    query.set('week', String(Number(match[2])));
  } else {
    query.set('year', year);
  }
  return query;
}

function formatAnalyticsPeriodLabel({ period, year, month, week }) {
  if (period === 'monthly' && month) {
    return new Date(Date.UTC(Number(year), Number(month) - 1, 1)).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  if (period === 'weekly' && week) {
    return formatWeekLabel(`${year}-W${String(week).padStart(2, '0')}`);
  }
  return String(year);
}

export default function EmployeeAnalyticsPage({ showPageTitle = true } = {}) {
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
  const [highlightedEmployeeKey, setHighlightedEmployeeKey] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [history, setHistory] = useState([]);
  const [historySummary, setHistorySummary] = useState(null);
  const [historyPeriodMeta, setHistoryPeriodMeta] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [employeesPage, setEmployeesPage] = useState(1);
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    setEmployeesPage(1);
  }, [period, month, week, year]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError('');
      try {
        const query = buildEmployeeAnalyticsQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });

        const response = await fetch(
          `${API_BASE}/employee-analytics?${query.toString()}`,
          {
            headers: { Authorization: `Bearer ${getToken()}` },
            signal: controller.signal,
          }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load employee analytics.');
        }
        if (active) setReport(data);
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setError(loadError.message || 'Failed to load employee analytics.');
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

  const selectedEmployeeKey = selectedEmployee?.employeeKey || '';
  useEffect(() => {
    setEmployeesPage(1);
  }, [period, month, week, year]);

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined;

    const controller = new AbortController();
    let active = true;

    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const query = buildEmployeeAnalyticsQuery({
          period,
          month,
          week,
          year,
          currentMonth,
          currentWeek,
        });
        query.set('page', String(historyPage));

        const response = await fetch(
          `${API_BASE}/employee-analytics/employees/${encodeURIComponent(selectedEmployeeKey)}/tickets?${query.toString()}`,
          {
            headers: { Authorization: `Bearer ${getToken()}` },
            signal: controller.signal,
          }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load employee ticket history.');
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
                Number(data.summary?.totalResolvedTickets || 0) /
                  Number(data.pageSize || HISTORY_PAGE_SIZE)
              )
            );
          setHistoryTotalPages(computedPages);
        }
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setHistoryError(loadError.message || 'Failed to load employee ticket history.');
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
  }, [selectedEmployeeKey, historyPage, period, month, week, year]);

  const availableYears = report?.availableYears?.length
    ? report.availableYears
    : [new Date().getUTCFullYear()];
  const yearOptions = Array.from(
    new Set([currentYear, ...availableYears.map((availableYear) => String(availableYear))])
  ).sort((a, b) => Number(b) - Number(a));
  const displayedPeriodLabel = report
    ? formatAnalyticsPeriodLabel({
        period: report.period,
        year: report.year,
        month: report.month,
        week: report.week,
      })
    : String(year);
  const historyPeriodLabel = historyPeriodMeta
    ? formatAnalyticsPeriodLabel(historyPeriodMeta)
    : displayedPeriodLabel;
  const weeklyResolvedTotal =
    report?.weeklyWaveChart?.reduce((total, day) => total + day.totalTickets, 0) || 0;
  const leaderboard = report?.leaderboard || [];
  const employees = report?.employees || [];
  const {
    safePage: safeEmployeesPage,
    totalPages: employeesTotalPages,
    pagedItems: paginatedEmployees,
  } = getPaginationSlice(employees, employeesPage, ANALYTICS_TABLE_PAGE_SIZE);
  const yearlyChartData = useMemo(() => {
    const chart = report?.yearlyLineChart;
    if (!chart?.labels || !chart?.series) return [];
    return chart.labels.map((monthLabel, monthIndex) => {
      const row = { month: monthLabel };
      chart.series.forEach((employee) => {
        row[employee.employeeKey] = employee.data[monthIndex] || 0;
      });
      return row;
    });
  }, [report]);

  function setHighlighted(entry) {
    const employeeKey = entry?.employeeKey || entry?.payload?.employeeKey;
    if (employeeKey) {
      setHighlightedEmployeeKey((current) => current === employeeKey ? '' : employeeKey);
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

  function openEmployeeHistory(employee) {
    if (!employee?.employeeKey) return;
    setHighlightedEmployeeKey(employee.employeeKey);
    resetHistoryState();
    setSelectedEmployee(employee);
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
            <h1>Employee Analytics</h1>
          ) : null}
          <p>Ticket workload and resolutions by employee</p>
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
          Loading employee analytics…
        </div>
      ) : error ? null : report ? (
        <>
          {loading && (
            <div className="client-analytics-refreshing" role="status">
              Updating analytics…
            </div>
          )}

          {report.period === 'weekly' ? (
            <div className="client-analytics-weekly">
              <section
                className="client-analytics-card client-analytics-weekly-chart-card"
                aria-labelledby="employee-analytics-weekly-title"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="employee-analytics-weekly-title">Weekly Resolved Tickets</h2>
                    <p>Resolved tickets · {displayedPeriodLabel}</p>
                  </div>
                  <div className="client-analytics-weekly-total">
                    <strong>{weeklyResolvedTotal.toLocaleString()}</strong>
                    <span>resolved tickets</span>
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
                        <CartesianGrid stroke="#edf1f4" strokeDasharray="3 3" vertical={false} />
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
                          name="Resolved tickets"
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
                  <div className="client-analytics-empty">No resolved tickets for this week.</div>
                )}
              </section>

              <section
                className="client-analytics-card client-analytics-weekly-leaderboard"
                aria-labelledby="employee-analytics-weekly-top"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="employee-analytics-weekly-top">Top 10 Employees</h2>
                    <p>Top 10 by resolved tickets · {displayedPeriodLabel}</p>
                  </div>
                </div>
                {leaderboard.length ? (
                  <ol className="client-analytics-leaderboard">
                    {leaderboard.map((employee, index) => (
                      <li
                        key={employee.employeeKey}
                        className={highlightedEmployeeKey === employee.employeeKey ? 'is-highlighted' : ''}
                      >
                        <span className="client-analytics-rank">{index + 1}</span>
                        <button
                          type="button"
                          className="client-analytics-client-link"
                          onClick={() => openEmployeeHistory(employee)}
                        >
                          {employee.name}
                        </button>
                        <strong>{employee.totalTickets}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="client-analytics-empty">No resolved tickets by employees in this period.</div>
                )}
              </section>
            </div>
          ) : (
            <div className="client-analytics-overview">
              <section
                className="client-analytics-card"
                aria-labelledby="employee-analytics-leaderboard-title"
              >
                <div className="client-analytics-card-heading">
                  <div>
                    <h2 id="employee-analytics-leaderboard-title">Top 10 Employees</h2>
                    <p>Top 10 by resolved tickets · {displayedPeriodLabel}</p>
                  </div>
                </div>
                {leaderboard.length ? (
                  <ol className="client-analytics-leaderboard">
                    {leaderboard.map((employee, index) => (
                      <li
                        key={employee.employeeKey}
                        className={highlightedEmployeeKey === employee.employeeKey ? 'is-highlighted' : ''}
                      >
                        <span className="client-analytics-rank">{index + 1}</span>
                        <button
                          type="button"
                          className="client-analytics-client-link"
                          onClick={() => openEmployeeHistory(employee)}
                        >
                          {employee.name}
                        </button>
                        <strong>{employee.totalTickets}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="client-analytics-empty">No resolved tickets by employees in this period.</div>
                )}
              </section>

              {report.period === 'monthly' ? (
                <section
                  className="client-analytics-card"
                  aria-labelledby="employee-analytics-chart-title"
                >
                  <div className="client-analytics-card-heading">
                    <div>
                      <h2 id="employee-analytics-chart-title">Resolved Tickets</h2>
                      <p>Resolved ticket totals by employee</p>
                    </div>
                  </div>
                  {report.monthlyBarChart?.length ? (
                    <div className="client-analytics-chart client-analytics-donut-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={report.monthlyBarChart}
                            dataKey="totalTickets"
                            nameKey="name"
                            innerRadius={62}
                            outerRadius={108}
                            paddingAngle={2}
                            shape={(props) => (
                              <SelectablePieSector
                                {...props}
                                highlightedEmployeeKey={highlightedEmployeeKey}
                              />
                            )}
                            onClick={setHighlighted}
                          >
                            {report.monthlyBarChart.map((entry, index) => (
                              <Cell
                                key={entry.employeeKey}
                                fill={CHART_COLORS[index % CHART_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip />
                          <Legend />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="client-analytics-empty">No resolved tickets for this month.</div>
                  )}
                </section>
              ) : (
                <section
                  className="client-analytics-card"
                  aria-labelledby="employee-analytics-yearly-chart-title"
                >
                  <div className="client-analytics-card-heading">
                    <div>
                      <h2 id="employee-analytics-yearly-chart-title">Yearly Resolved Tickets</h2>
                      <p>Monthly resolved tickets by employee · {displayedPeriodLabel}</p>
                    </div>
                  </div>
                  {yearlyChartData.length && report.yearlyLineChart?.series?.length ? (
                    <div className="client-analytics-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={yearlyChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                          <CartesianGrid stroke="#edf1f4" strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="month" axisLine={false} tickLine={false} />
                          <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                          <Tooltip />
                          <Legend />
                          {report.yearlyLineChart.series.map((employee, index) => (
                            <Line
                              key={employee.employeeKey}
                              type="monotone"
                              dataKey={employee.employeeKey}
                              name={employee.name}
                              stroke={CHART_COLORS[index % CHART_COLORS.length]}
                              strokeWidth={2}
                              dot={false}
                              isAnimationActive={!prefersReducedMotion}
                            />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="client-analytics-empty">No resolved tickets for this year.</div>
                  )}
                </section>
              )}
            </div>
          )}

          {report.period !== 'weekly' && (
            <section className="client-analytics-card client-analytics-table-card">
              <div className="client-analytics-card-heading">
                <div>
                  <h2>Employee Ticket Performance</h2>
                </div>
                <span className="client-analytics-record-count">
                  {employees.length} employees · {displayedPeriodLabel}
                </span>
              </div>
              {employees.length ? (
                <>
                <div className="client-analytics-table-wrap">
                  <table className="client-analytics-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Designation</th>
                        <th>Account Status</th>
                        <th>Assigned</th>
                        <th>Open</th>
                        <th>In Progress</th>
                        <th>Resolved</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedEmployees.map((employee) => (
                        <tr
                          key={employee.employeeKey}
                          className={highlightedEmployeeKey === employee.employeeKey ? 'is-highlighted' : ''}
                        >
                          <td>
                            <button
                              type="button"
                              className="client-analytics-client-link"
                              onClick={() => openEmployeeHistory(employee)}
                            >
                              {employee.name}
                            </button>
                          </td>
                          <td>{employee.designation || '—'}</td>
                          <td>
                            <span className={`client-analytics-status ${getEmployeeStatusClass(employee.status)}`}>
                              {employee.status}
                            </span>
                          </td>
                          <td>{employee.totalAssignedTickets}</td>
                          <td>{employee.openTickets}</td>
                          <td>{employee.inProgressTickets}</td>
                          <td>{employee.resolvedAssignedTickets}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={safeEmployeesPage}
                  totalPages={employeesTotalPages}
                  onPageChange={setEmployeesPage}
                  alwaysShow={true}
                />
              </>
              ) : (
                <div className="client-analytics-empty">No employees found.</div>
              )}
            </section>
          )}
        </>
      ) : (
        <div className="client-analytics-empty">No analytics data found.</div>
      )}

      {selectedEmployee && (
        <div
          className="client-analytics-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedEmployee(null);
          }}
        >
          <section
            className="client-analytics-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="employee-analytics-history-title"
          >
            <header className="client-analytics-history-header">
              <div>
                <h2 id="employee-analytics-history-title">{selectedEmployee.name}</h2>
                <p>
                  {historyPeriodLabel} · Resolved ticket history
                  {selectedEmployee.designation ? ` · ${selectedEmployee.designation}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="client-analytics-modal-close"
                onClick={() => setSelectedEmployee(null)}
                aria-label="Close employee resolved ticket history"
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
                        <span>
                          Resolved {formatDate(ticket.resolvedAt)}
                        </span>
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
    </div>
  );
}
