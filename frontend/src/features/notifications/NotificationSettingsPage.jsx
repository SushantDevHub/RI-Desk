import { useState, useEffect, useRef, useCallback } from 'react';
import {
  getNotificationSettings,
  toggleEventChannel,
  saveNotificationEventTemplate,
  getNotificationHistory,
} from './notificationSettingsApi.js';
import DateFilterInput from '../../components/DateFilterInput.jsx';
import '../../styles/NotificationSettingsPage.css';

const MAX_CONTENT_LENGTH = 165;

function formatDateTime(value) {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function toLocalDateInputKey(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function NotificationSettingsPage() {
  const [activeTab, setActiveTab] = useState('events'); // 'events' | 'history'
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyToggleKey, setBusyToggleKey] = useState('');

  // Edit modal state
  const [editingEvent, setEditingEvent] = useState(null);
  const [editorTab, setEditorTab] = useState('email'); // 'email' | 'whatsapp'
  const [editorForm, setEditorForm] = useState({
    emailEnabled: true,
    whatsappEnabled: true,
    emailSubject: '',
    emailHtmlBody: '',
    whatsappBody: '',
  });
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [modalError, setModalError] = useState('');
  const emailBodyRef = useRef(null);
  const whatsappBodyRef = useRef(null);

  // History state
  const [historyItems, setHistoryItems] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  const [viewingLog, setViewingLog] = useState(null);
  const [historyFilters, setHistoryFilters] = useState({
    eventKey: '',
    channel: '',
    status: '',
  });

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await getNotificationSettings();
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load notification settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (filters = historyFilters) => {
    setHistoryLoading(true);
    try {
      const data = await getNotificationHistory({
        eventKey: filters.eventKey,
        channel: filters.channel,
        status: filters.status,
        limit: 100,
      });
      setHistoryItems(Array.isArray(data.history) ? data.history : []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load notification history.');
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFilters]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (activeTab === 'history') {
      loadHistory(historyFilters);
    }
  }, [activeTab, historyFilters, loadHistory]);

  useEffect(() => {
    setHistoryPage(1);
  }, [historySearch, fromDate, toDate, historyFilters, historyPageSize]);

  async function handleToggle(eventItem, channel) {
    const busyId = `${eventItem.eventKey}:${channel}`;
    const nextValue =
      channel === 'email' ? !eventItem.emailEnabled : !eventItem.whatsappEnabled;

    setBusyToggleKey(busyId);
    setErrorMsg('');
    try {
      const res = await toggleEventChannel(eventItem.eventKey, channel, nextValue);
      setEvents((prev) =>
        prev.map((item) =>
          item.eventKey === eventItem.eventKey ? res.event : item
        )
      );
    } catch (err) {
      setErrorMsg(err.message || 'Failed to update toggle.');
    } finally {
      setBusyToggleKey('');
    }
  }

  function openEditModal(eventItem) {
    setEditingEvent(eventItem);
    setEditorTab('email');
    setModalError('');
    setEditorForm({
      emailEnabled: Boolean(eventItem.emailEnabled),
      whatsappEnabled: Boolean(eventItem.whatsappEnabled),
      emailSubject: eventItem.emailSubject || '',
      emailHtmlBody: eventItem.emailHtmlBody || '',
      whatsappBody: eventItem.whatsappBody || '',
    });
  }

  function insertPlaceholder(token) {
    const targetRef = editorTab === 'email' ? emailBodyRef.current : whatsappBodyRef.current;
    const fieldName = editorTab === 'email' ? 'emailHtmlBody' : 'whatsappBody';
    const currentValue = editorForm[fieldName] || '';

    if (targetRef && typeof targetRef.selectionStart === 'number') {
      const start = targetRef.selectionStart;
      const end = targetRef.selectionEnd ?? start;
      const next = `${currentValue.slice(0, start)}${token}${currentValue.slice(end)}`.slice(
        0,
        MAX_CONTENT_LENGTH
      );
      setEditorForm((prev) => ({ ...prev, [fieldName]: next }));
      requestAnimationFrame(() => {
        targetRef.focus();
        const cursorPos = Math.min(start + token.length, MAX_CONTENT_LENGTH);
        targetRef.setSelectionRange(cursorPos, cursorPos);
      });
    } else {
      const next = `${currentValue}${token}`.slice(0, MAX_CONTENT_LENGTH);
      setEditorForm((prev) => ({ ...prev, [fieldName]: next }));
    }
  }

  async function handleSaveTemplate(e) {
    e.preventDefault();
    if (!editingEvent) return;
    setModalError('');

    const cleanSubject = editorForm.emailSubject.trim();
    const cleanEmailContent = editorForm.emailHtmlBody.trim();
    const cleanWhatsappContent = editorForm.whatsappBody.trim();

    if (!cleanSubject) {
      setModalError('Email subject cannot be empty.');
      return;
    }
    if (!cleanEmailContent) {
      setModalError('Email message content cannot be empty.');
      return;
    }
    if (cleanEmailContent.length > MAX_CONTENT_LENGTH) {
      setModalError(`Email message content cannot exceed ${MAX_CONTENT_LENGTH} characters.`);
      return;
    }
    if (!cleanWhatsappContent) {
      setModalError('WhatsApp message content cannot be empty.');
      return;
    }
    if (cleanWhatsappContent.length > MAX_CONTENT_LENGTH) {
      setModalError(`WhatsApp message content cannot exceed ${MAX_CONTENT_LENGTH} characters.`);
      return;
    }

    setSavingTemplate(true);
    try {
      const res = await saveNotificationEventTemplate(editingEvent.eventKey, {
        ...editorForm,
        emailSubject: cleanSubject,
        emailHtmlBody: cleanEmailContent,
        whatsappBody: cleanWhatsappContent,
      });
      setEvents((prev) =>
        prev.map((item) =>
          item.eventKey === editingEvent.eventKey ? res.event : item
        )
      );
      setEditingEvent(null);
    } catch (err) {
      setModalError(err.message || 'Failed to save notification template.');
    } finally {
      setSavingTemplate(false);
    }
  }

  return (
    <div className="notif-settings-page">
      <div className="notif-header-row">
        <div>
          <h1 className="db-page-title" style={{ marginBottom: 2 }}>
           Manage Notifications
          </h1>
        </div>
      </div>

      <div className="notif-tab-bar" role="tablist" aria-label="Notification Management Tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'events'}
          className={`notif-tab-btn ${activeTab === 'events' ? 'active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          Notification Events
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`notif-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          Notification History
        </button>
      </div>

      {errorMsg && (
        <div className="notif-banner error" role="alert">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
          >
            ×
          </button>
        </div>
      )}

      {activeTab === 'events' && (
        <div className="notif-events-card">
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>
              Loading notification events...
            </div>
          ) : (
            <div className="notif-events-table-wrap">
              <table className="notif-events-table">
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>#</th>
                    <th>Notification</th>
                    <th>Email</th>
                    <th>WhatsApp</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((item, idx) => (
                    <tr key={item.eventKey}>
                      <td className="notif-col-num">{idx + 1}</td>
                      <td>
                        <div className="notif-event-title">{item.label}</div>
                      </td>
                      <td>
                        <div className="notif-switch-wrap">
                          <label className="notif-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(item.emailEnabled)}
                              disabled={busyToggleKey === `${item.eventKey}:email`}
                              onChange={() => handleToggle(item, 'email')}
                              aria-label={`Toggle Email for ${item.label}`}
                            />
                            <span className="notif-switch-slider" />
                          </label>
                          <span className="notif-switch-label">
                            {item.emailEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="notif-switch-wrap">
                          <label className="notif-switch">
                            <input
                              type="checkbox"
                              checked={Boolean(item.whatsappEnabled)}
                              disabled={busyToggleKey === `${item.eventKey}:whatsapp`}
                              onChange={() => handleToggle(item, 'whatsapp')}
                              aria-label={`Toggle WhatsApp for ${item.label}`}
                            />
                            <span className="notif-switch-slider wa" />
                          </label>
                          <span className="notif-switch-label">
                            {item.whatsappEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="notif-row-actions">
                          <button
                            type="button"
                            className="notif-edit-btn"
                            onClick={() => openEditModal(item)}
                            title={`Edit ${item.label} template`}
                          >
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
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                            </svg>
                            <span>Edit</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (() => {
        const searchLower = historySearch.trim().toLowerCase();
        const filteredHistory = historyItems.filter((log) => {
          const logDate = toLocalDateInputKey(log.createdAt);
          if (fromDate && (!logDate || logDate < fromDate)) {
            return false;
          }
          if (toDate && (!logDate || logDate > toDate)) {
            return false;
          }
          if (searchLower) {
            return [log.recipient, log.recipientName, log.eventLabel, log.eventKey, log.errorMessage]
              .some((val) => String(val || '').toLowerCase().includes(searchLower));
          }
          return true;
        });
        const hasActiveHistoryFilters =
          Boolean(historySearch.trim()) ||
          Boolean(fromDate) ||
          Boolean(toDate) ||
          Boolean(historyFilters.eventKey) ||
          Boolean(historyFilters.channel) ||
          Boolean(historyFilters.status);

        const totalRecords = filteredHistory.length;
        const totalPages = Math.max(1, Math.ceil(totalRecords / historyPageSize));
        const safePage = Math.min(historyPage, totalPages);
        const startIdx = (safePage - 1) * historyPageSize;
        const paginatedHistory = filteredHistory.slice(startIdx, startIdx + historyPageSize);
        const showFrom = totalRecords === 0 ? 0 : startIdx + 1;
        const showTo = Math.min(startIdx + historyPageSize, totalRecords);

        return (
          <>
            <div className="notif-toolbar">
              <div className="notif-search-wrap">
                <svg
                  className="notif-search-icon"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  className="notif-search-input"
                  placeholder="Search recipient, event, or status details..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  aria-label="Search notification history"
                />
              </div>

              <div className="notif-filters-wrap">
                <select
                  className="notif-filter-select select-event-filter"
                  value={historyFilters.eventKey}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({ ...prev, eventKey: e.target.value }))
                  }
                  aria-label="Filter by Event"
                >
                  <option value="">All Events</option>
                  {events.map((ev) => (
                    <option key={ev.eventKey} value={ev.eventKey}>
                      {ev.label}
                    </option>
                  ))}
                </select>

                <select
                  className="notif-filter-select select-channel-filter"
                  value={historyFilters.channel}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({ ...prev, channel: e.target.value }))
                  }
                  aria-label="Filter by Platform"
                >
                  <option value="">All Platforms</option>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>

                <select
                  className="notif-filter-select select-status-filter"
                  value={historyFilters.status}
                  onChange={(e) =>
                    setHistoryFilters((prev) => ({ ...prev, status: e.target.value }))
                  }
                  aria-label="Filter by Status"
                >
                  <option value="">All Statuses</option>
                  <option value="sent">Sent</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>

            <div className="notif-rows-bar">
              <div className="notif-date-range-wrap">
                <DateFilterInput
                  id="history-from-date"
                  label="From Date"
                  value={fromDate}
                  maxDate={toDate || undefined}
                  onChange={setFromDate}
                />

                <DateFilterInput
                  id="history-to-date"
                  label="To Date"
                  value={toDate}
                  minDate={fromDate || undefined}
                  onChange={setToDate}
                />

                <button
                  type="button"
                  className="notif-clear-filters-btn"
                  onClick={() => {
                    setHistorySearch('');
                    setFromDate('');
                    setToDate('');
                    setHistoryFilters({ eventKey: '', channel: '', status: '' });
                  }}
                  disabled={!hasActiveHistoryFilters}
                >
                  Clear
                </button>
              </div>

                <label className="notif-pagesize-label">
                  <span>Show</span>
                  <select
                    className="notif-pagesize-select"
                    value={historyPageSize}
                    onChange={(e) => setHistoryPageSize(Number(e.target.value) || 10)}
                    aria-label="Notification history rows per page"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
            </div>

            <div className="notif-events-card">
              <div className="notif-events-table-wrap">
                <table className="notif-events-table notif-history-table">
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Event</th>
                      <th>Platform</th>
                      <th>Status</th>
                      <th>Date</th>
                      <th style={{ width: 84, textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyLoading ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 32 }}>
                          Loading notification history...
                        </td>
                      </tr>
                    ) : paginatedHistory.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: 32 }}>
                          No notification delivery history recorded yet.
                        </td>
                      </tr>
                    ) : (
                      paginatedHistory.map((log) => (
                        <tr key={log.id}>
                          <td>
                            <div className="notif-history-recipient">{log.recipient || '—'}</div>
                            {log.recipientName && (
                              <div className="notif-history-subtext">{log.recipientName}</div>
                            )}
                          </td>
                          <td>
                            <span style={{ fontWeight: 600 }}>{log.eventLabel || log.eventKey}</span>
                          </td>
                          <td>
                            <span className={`notif-badge ${log.channel}`}>
                              {log.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                            </span>
                          </td>
                          <td>
                            <span className={`notif-badge ${log.status}`}>{log.status}</span>
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: '#475569' }}>
                            {formatDateTime(log.createdAt)}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="notif-view-icon-btn"
                              onClick={() => setViewingLog(log)}
                              title="View delivered content"
                              aria-label="View delivered content"
                            >
                              <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                <circle cx="12" cy="12" r="3" />
                              </svg>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="notif-pagination-bar">
                  <button
                    type="button"
                    className="notif-page-btn"
                    disabled={safePage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="notif-page-indicator">
                    Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
                  </span>
                  <button
                    type="button"
                    className="notif-page-btn"
                    disabled={safePage >= totalPages}
                    onClick={() => setHistoryPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </>
        );
      })()}

      {/* ── Edit Event Format Modal ── */}
      {editingEvent && (
        <div
          className="notif-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingTemplate) {
              setEditingEvent(null);
            }
          }}
        >
          <div className="notif-modal" role="dialog" aria-modal="true" aria-labelledby="notif-modal-title">
            <div className="notif-modal-header">
              <div>
                <h2 id="notif-modal-title">Edit Template — {editingEvent.label}</h2>
              </div>
              <button
                type="button"
                className="notif-modal-close"
                onClick={() => setEditingEvent(null)}
                disabled={savingTemplate}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
              <div className="notif-modal-body">
                {modalError && (
                  <div className="notif-banner error" role="alert">
                    <span>{modalError}</span>
                  </div>
                )}

                <div className="notif-placeholder-bar">
                  <span className="notif-placeholder-label">Insert Placeholder:</span>
                  {(editingEvent.placeholders || []).map((ph) => (
                    <button
                      key={ph.token}
                      type="button"
                      className="notif-token-chip"
                      title={`Insert ${ph.label}`}
                      onClick={() => insertPlaceholder(ph.token)}
                    >
                      {ph.token}
                    </button>
                  ))}
                </div>

                <div className="notif-editor-tabs">
                  <button
                    type="button"
                    className={`notif-tab-btn ${editorTab === 'email' ? 'active' : ''}`}
                    onClick={() => setEditorTab('email')}
                  >
                    Email Format
                  </button>
                  <button
                    type="button"
                    className={`notif-tab-btn ${editorTab === 'whatsapp' ? 'active' : ''}`}
                    onClick={() => setEditorTab('whatsapp')}
                  >
                    WhatsApp Format
                  </button>
                </div>

                {editorTab === 'email' ? (
                  <div className="notif-editor-pane">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={editorForm.emailEnabled}
                        onChange={(e) =>
                          setEditorForm((prev) => ({
                            ...prev,
                            emailEnabled: e.target.checked,
                          }))
                        }
                      />
                      Enable Email notification for {editingEvent.label}
                    </label>

                    <div>
                      <label className="notif-field-label" htmlFor="editor-email-subject">
                        Email Subject *
                      </label>
                      <input
                        id="editor-email-subject"
                        type="text"
                        className="notif-input"
                        maxLength={255}
                        value={editorForm.emailSubject}
                        onChange={(e) =>
                          setEditorForm((prev) => ({ ...prev, emailSubject: e.target.value }))
                        }
                        required
                      />
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="notif-field-label" htmlFor="editor-email-html">
                          Message Content *
                        </label>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color:
                              editorForm.emailHtmlBody.length >= MAX_CONTENT_LENGTH
                                ? '#b91c1c'
                                : '#64748b',
                          }}
                        >
                          {editorForm.emailHtmlBody.length} / {MAX_CONTENT_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="editor-email-html"
                        ref={emailBodyRef}
                        className="notif-textarea"
                        style={{ minHeight: 100, fontFamily: 'inherit', fontSize: 13.5 }}
                        maxLength={MAX_CONTENT_LENGTH}
                        value={editorForm.emailHtmlBody}
                        onChange={(e) =>
                          setEditorForm((prev) => ({
                            ...prev,
                            emailHtmlBody: e.target.value.slice(0, MAX_CONTENT_LENGTH),
                          }))
                        }
                        required
                      />
                    </div>
                  </div>
                ) : (
                  <div className="notif-editor-pane">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={editorForm.whatsappEnabled}
                        onChange={(e) =>
                          setEditorForm((prev) => ({
                            ...prev,
                            whatsappEnabled: e.target.checked,
                          }))
                        }
                      />
                      Enable WhatsApp notification for {editingEvent.label}
                    </label>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="notif-field-label" htmlFor="editor-wa-body">
                          Message Content *
                        </label>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color:
                              editorForm.whatsappBody.length >= MAX_CONTENT_LENGTH
                                ? '#b91c1c'
                                : '#64748b',
                          }}
                        >
                          {editorForm.whatsappBody.length} / {MAX_CONTENT_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="editor-wa-body"
                        ref={whatsappBodyRef}
                        className="notif-textarea"
                        style={{ minHeight: 100, fontFamily: 'inherit', fontSize: 13.5 }}
                        maxLength={MAX_CONTENT_LENGTH}
                        value={editorForm.whatsappBody}
                        onChange={(e) =>
                          setEditorForm((prev) => ({
                            ...prev,
                            whatsappBody: e.target.value.slice(0, MAX_CONTENT_LENGTH),
                          }))
                        }
                        required
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="notif-modal-footer">
                <button
                  type="button"
                  className="notif-btn-secondary"
                  onClick={() => setEditingEvent(null)}
                  disabled={savingTemplate}
                >
                  Cancel
                </button>
                <button type="submit" className="notif-btn-primary" disabled={savingTemplate}>
                  {savingTemplate ? 'Saving Template...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── View Notification Log Modal ── */}
      {viewingLog && (
        <div
          className="notif-modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setViewingLog(null);
            }
          }}
        >
          <div
            className="notif-modal notif-log-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notif-log-modal-title"
          >
            <div className="notif-modal-header">
              <div>
                <h2 id="notif-log-modal-title">
                  Notification Log — {viewingLog.eventLabel || viewingLog.eventKey}
                </h2>
              </div>
              <button
                type="button"
                className="notif-modal-close"
                onClick={() => setViewingLog(null)}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>

            <div className="notif-modal-body">
              <div className="notif-log-detail-grid">
                <div className="notif-log-detail-item">
                  <span className="notif-log-detail-label">Platform</span>
                  <div>
                    <span className={`notif-badge ${viewingLog.channel}`}>
                      {viewingLog.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                    </span>
                  </div>
                </div>
                <div className="notif-log-detail-item">
                  <span className="notif-log-detail-label">Status</span>
                  <div>
                    <span className={`notif-badge ${viewingLog.status}`}>{viewingLog.status}</span>
                  </div>
                </div>
                <div className="notif-log-detail-item">
                  <span className="notif-log-detail-label">Recipient</span>
                  <div className="notif-log-detail-val">
                    {viewingLog.recipient || '—'}
                    {viewingLog.recipientName ? ` (${viewingLog.recipientName})` : ''}
                  </div>
                </div>
                <div className="notif-log-detail-item">
                  <span className="notif-log-detail-label">Date</span>
                  <div className="notif-log-detail-val">{formatDateTime(viewingLog.createdAt)}</div>
                </div>
              </div>

              {viewingLog.channel === 'email' && viewingLog.subject && (
                <div>
                  <span className="notif-field-label">Subject</span>
                  <div className="notif-log-content-box">{viewingLog.subject}</div>
                </div>
              )}

              <div>
                <span className="notif-field-label">
                  {viewingLog.channel === 'whatsapp' ? 'WhatsApp Content' : 'Email Content'}
                </span>
                <div className="notif-log-content-box">
                  {viewingLog.messagePreview || 'No content recorded.'}
                </div>
              </div>

              {viewingLog.status === 'failed' && viewingLog.errorMessage && (
                <div>
                  <span className="notif-field-label">Failure Reason</span>
                  <div className="notif-log-content-box is-error">{viewingLog.errorMessage}</div>
                </div>
              )}
            </div>

            <div className="notif-modal-footer">
              <button
                type="button"
                className="notif-btn-secondary"
                onClick={() => setViewingLog(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
