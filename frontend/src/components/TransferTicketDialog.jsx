import { useState, useEffect } from 'react';
import { getToken } from '../api/authApi.js';
import { API_BASE } from '../config/api.js';
import { validateTransferForm, firstErrorMessage } from '../utils/formValidation.js';
import { handleFormEnterKeyDown } from '../utils/formNavigation.js';
import './TransferTicketDialog.css';

const API = API_BASE;

function capitalize(str = '') {
  if (!str) return '';
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

function formatStatus(status = '') {
  const s = String(status).toLowerCase();
  if (s === 'in-progress') return 'In Progress';
  if (s === 'resolved') return 'Resolved';
  if (s === 'open') return 'Open';
  return capitalize(status);
}

async function parseResponse(res) {
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text && !text.includes('<!DOCTYPE') ? text : `Request failed (${res.status})` };
  }
  return { ok: res.ok, status: res.status, data };
}

function getLoggedInUser() {
  try {
    const token = getToken();
    if (!token) return null;
    const payload = token.split('.')[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export default function TransferTicketDialog({
  ticket,
  employees: initialEmployees = [],
  currentUser,
  onClose,
  onSuccess,
}) {
  if (!ticket) return null;

  const activeUser = currentUser || getLoggedInUser();

  const [employees, setEmployees] = useState(
    Array.isArray(initialEmployees) ? initialEmployees : []
  );
  const [employeesLoading, setEmployeesLoading] = useState(
    !(Array.isArray(initialEmployees) && initialEmployees.length > 0)
  );
  const [transferToId, setTransferToId] = useState('');
  const [workLeftDescription, setWorkLeftDescription] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Fetch employees (/tickets/employees with /users fallback)
  useEffect(() => {
    let isMounted = true;
    async function loadEmployees() {
      const hasInitial = Array.isArray(initialEmployees) && initialEmployees.length > 0;
      if (hasInitial) {
        setEmployees(initialEmployees);
      }
      try {
        if (!hasInitial) setEmployeesLoading(true);
        const headers = {
          Authorization: `Bearer ${getToken()}`,
        };
        let result = parseResponse(
          await fetch(`${API}/tickets/employees`, { headers })
        );
        result = await result;
        if (!result.ok) {
          result = await parseResponse(await fetch(`${API}/users`, { headers }));
        }

        if (result.ok && isMounted) {
          const list = Array.isArray(result.data.employees)
            ? result.data.employees
            : Array.isArray(result.data)
            ? result.data.filter(
                (u) => String(u.role || '').trim().toLowerCase() === 'employee'
              )
            : [];
          if (list.length > 0 || !hasInitial) {
            setEmployees(list);
          }
        } else if (!result.ok && isMounted && !hasInitial) {
          setError(result.data?.error || 'Failed to load employees list.');
        }
      } catch (err) {
        console.error('Failed to load employees for transfer:', err);
        if (isMounted && !hasInitial) {
          setError('Failed to load employees list.');
        }
      } finally {
        if (isMounted) setEmployeesLoading(false);
      }
    }

    loadEmployees();
    return () => {
      isMounted = false;
    };
  }, [initialEmployees]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const errs = validateTransferForm({
      transferToId,
      workLeftDescription,
      ticketStatus: ticket.status,
      currentUserId: activeUser?.id,
    });
    if (Object.keys(errs).length > 0) {
      setError(firstErrorMessage(errs));
      return;
    }

    const trimmedNotes = workLeftDescription.trim();

    setTransferring(true);
    try {
      const res = await fetch(`${API}/tickets/${ticket.id}/transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({
          transferToId,
          workLeftDescription: trimmedNotes,
        }),
      });

      const { ok, data } = await parseResponse(res);
      if (!ok) {
        throw new Error(data.error || data.message || 'Failed to transfer ticket.');
      }

      setSuccess(data.message || 'Ticket successfully transferred!');

      // Notify parent & global subscribers
      if (onSuccess) {
        onSuccess(data.ticket);
      }

      window.dispatchEvent(
        new CustomEvent('tickets-updated', {
          detail: data.ticket,
        })
      );

      window.dispatchEvent(
        new CustomEvent('notifications-updated', {
          detail: data.notification,
        })
      );

      try {
        localStorage.setItem('ri_desk_notif_sync', Date.now().toString());
      } catch (storageErr) {
        // ignore
      }

      // Close dialog shortly after displaying success
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err) {
      setError(err.message || 'Error occurred while transferring ticket.');
    } finally {
      setTransferring(false);
    }
  }

  const currentAssigneeName = ticket.assignedTo || 'Unassigned';

  return (
    <div
      className="transfer-dialog-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !transferring) onClose();
      }}
    >
      <div
        className="transfer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="transfer-ticket-title"
      >
        {/* Header */}
        <div className="transfer-dialog-header">
          <div className="transfer-dialog-header-left">
            <div className="transfer-dialog-icon-badge">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M17 1l4 4-4 4" />
                <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                <path d="M7 23l-4-4 4-4" />
                <path d="M21 13v2a4 4 0 0 1-4 4H3" />
              </svg>
            </div>
            <div>
              <h2 id="transfer-ticket-title" className="transfer-dialog-title">
                Transfer Ticket <span className="transfer-dialog-id">{ticket.id}</span>
              </h2>
              <p className="transfer-dialog-sub">
                Reassign ticket to another employee
              </p>
            </div>
          </div>
          <button
            type="button"
            className="transfer-dialog-close-btn"
            onClick={onClose}
            disabled={transferring}
            aria-label="Close transfer dialog"
          >
            ×
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} onKeyDown={handleFormEnterKeyDown} noValidate>
          <div className="transfer-dialog-body">
            {/* Context Card */}
            <div className="transfer-ticket-info-card">
              <div className="transfer-info-item">
                <span className="transfer-info-label">Currently Assigned</span>
                <span className="transfer-info-val highlight-assignee">
                  {currentAssigneeName}
                </span>
              </div>
              <div className="transfer-info-item">
                <span className="transfer-info-label">Client Name</span>
                <span className="transfer-info-val">
                  {ticket.client || ticket.customer || '—'}
                </span>
              </div>
              <div className="transfer-info-item">
                <span className="transfer-info-label">Status</span>
                <span className="transfer-info-val">
                  {formatStatus(ticket.status || 'open')}
                </span>
              </div>
              <div className="transfer-info-item">
                <span className="transfer-info-label">Priority</span>
                <span className="transfer-info-val">
                  {capitalize(ticket.priority || 'medium')}
                </span>
              </div>
            </div>

            {/* Error / Success Alerts */}
            {error && (
              <div className="transfer-alert error">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="transfer-alert success">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>{success}</span>
              </div>
            )}

            {/* Transfer To Field */}
            <div className="transfer-field">
              <label htmlFor="transfer-employee-select" className="transfer-label">
                Transfer To <span className="req">*</span>
              </label>
              <select
                id="transfer-employee-select"
                className="transfer-select"
                value={transferToId}
                onChange={(e) => {
                  setTransferToId(e.target.value);
                  setError('');
                }}
                disabled={transferring || employeesLoading}
                required
              >
                <option value="">
                  {employeesLoading ? 'Loading employees...' : 'Select Employee to Transfer To...'}
                </option>
                {(() => {
                  const otherEmployees = employees
                    .filter(
                      (emp) => !activeUser?.id || String(emp.id) !== String(activeUser.id)
                    )
                    .sort((a, b) => {
                      const aInactive = String(a.status || 'active').toLowerCase() === 'inactive' ? 1 : 0;
                      const bInactive = String(b.status || 'active').toLowerCase() === 'inactive' ? 1 : 0;
                      if (aInactive !== bInactive) return aInactive - bInactive;
                      return String(a.name || '').localeCompare(String(b.name || ''));
                    });

                  if (otherEmployees.length === 0 && !employeesLoading) {
                    return <option value="" disabled>No other employees available</option>;
                  }

                  return otherEmployees.map((emp) => {
                    const isInactive =
                      String(emp.status || 'active').trim().toLowerCase() === 'inactive';
                    const isCurrent =
                      String(emp.id) === String(ticket.assignedToId) ||
                      (ticket.assignedTo &&
                        String(emp.name || '').trim().toLowerCase() ===
                          String(ticket.assignedTo || '').trim().toLowerCase());

                    const tags = [];
                    if (isCurrent) tags.push('Currently Assigned');
                    if (isInactive) tags.push('Inactive');
                    const suffix = tags.length > 0 ? ` (${tags.join(', ')})` : '';

                    return (
                      <option key={emp.id} value={emp.id} disabled={isCurrent || isInactive}>
                        {emp.name}
                        {suffix}
                      </option>
                    );
                  });
                })()}
              </select>
            </div>

            {/* Work Left Description Field */}
            <div className="transfer-field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="transfer-work-left-textarea" className="transfer-label">
                  Work Left :<span className="req">*</span>
                </label>
                <span
                  style={{
                    fontSize: '11.5px',
                    color: workLeftDescription.length >= 250 ? '#dc2626' : '#64748b',
                    fontWeight: 600,
                  }}
                >
                  {workLeftDescription.length}/250
                </span>
              </div>
              <textarea
                id="transfer-work-left-textarea"
                className="transfer-textarea"
                rows={3}
                maxLength={250}
                value={workLeftDescription}
                onChange={(e) => {
                  setWorkLeftDescription(e.target.value.slice(0, 250));
                  setError('');
                }}
                disabled={transferring}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                <p className="transfer-hint">
                  This description will be recorded in the transfer history log.
                </p>
                <span style={{ fontSize: '11px', color: '#64748b' }}>
                  {Math.max(0, 250 - workLeftDescription.length)} chars left
                </span>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="transfer-dialog-footer">
            <button
              type="button"
              className="transfer-cancel-btn"
              onClick={onClose}
              disabled={transferring}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="transfer-submit-btn"
              disabled={transferring || !transferToId || !workLeftDescription.trim()}
            >
              {transferring ? (
                <>
                  <span className="transfer-btn-spinner" />
                  <span>Transferring...</span>
                </>
              ) : (
                <>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="15 14 20 9 15 4" />
                    <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
                  </svg>
                  <span>Transfer Ticket</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
