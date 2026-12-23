import RoundedSelect from '../../components/RoundedSelect.jsx';
import { useState, useEffect } from 'react';
import { getToken } from '../auth/authApi.js';
import { sendChannelNotification } from '../notifications/notificationApi.js';
import { API_BASE } from '../../config/api.js';
import {
  getDefaultDeskLink,
  buildAskWhatsAppMessage,
  buildAskEmailBody,
  resolveCurrentUserName,
  resolveAssignedTicketEmployee,
} from './askMessage.js';
import '../../styles/AskEmployeeDialog.css';

const API = API_BASE;

export default function AskEmployeeDialog({
  ticket,
  employees: initialEmployees = [],
  currentUser,
  onClose,
}) {
  const [employeesList, setEmployeesList] = useState(initialEmployees);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [adminQuery, setAdminQuery] = useState('');
  const [deskLink, setDeskLink] = useState(() => getDefaultDeskLink(ticket));
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  useEffect(() => {
    setDeskLink(getDefaultDeskLink(ticket));
  }, [ticket?.id, ticket?.ticketNumber]);

  // Fetch employees if initial list is empty
  useEffect(() => {
    if (!ticket) return undefined;
    let isMounted = true;
    async function loadEmployees() {
      if (initialEmployees && initialEmployees.length > 0) {
        setEmployeesList(initialEmployees);
        return;
      }
      try {
        setLoadingEmployees(true);
        const token = getToken();
        if (!token) return;
        const res = await fetch(`${API}/tickets/employees`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.employees) && isMounted) {
            setEmployeesList(data.employees);
          }
        }
      } catch (err) {
        console.error('Failed to load employees for AskEmployeeDialog:', err);
      } finally {
        if (isMounted) setLoadingEmployees(false);
      }
    }

    loadEmployees();
    return () => {
      isMounted = false;
    };
  }, [initialEmployees, ticket]);

  // Clear selection if current selected employee is no longer in the list
  useEffect(() => {
    if (!ticket || !employeesList || employeesList.length === 0) return;

    if (selectedEmployeeId) {
      const exists = employeesList.some(
        (e) => String(e.id) === String(selectedEmployeeId)
      );
      if (!exists) {
        setSelectedEmployeeId('');
      }
    }
  }, [employeesList, ticket, selectedEmployeeId]);

  if (!ticket) return null;

  // Resolve target employee automatically when ticket is already assigned
  const assignment = resolveAssignedTicketEmployee(ticket, employeesList);
  const selectedEmployee = assignment.isAssigned
    ? assignment.employee
    : employeesList.find((e) => String(e.id) === String(selectedEmployeeId)) || null;

  const adminName = resolveCurrentUserName(currentUser, getToken(), 'Admin User');

  const clientName = ticket.client || ticket.customer || 'Client';
  const clientMobile = ticket.clientMobile || ticket.customerMobile || ticket.mobileNumber || '';
  const clientEmail = ticket.clientEmail || ticket.customerEmail || ticket.email || '';

  const employeeName = selectedEmployee?.name || assignment.assignedName || 'Employee';
  const employeeMobile = selectedEmployee?.mobileNumber || '';
  const employeeEmail = selectedEmployee?.email || '';
  const hasQuery = adminQuery.trim().length > 0;
  const canSend =
    hasQuery &&
    (assignment.isAssigned ? !loadingEmployees : Boolean(selectedEmployee));

  // Generate clean plain-text message for WhatsApp
  function buildMessageText() {
    return buildAskWhatsAppMessage({
      recipientName: employeeName,
      senderLabel: `${adminName} (Admin)`,
      messageHeading: 'Instruction',
      messageText:
        adminQuery.trim() ||
        'Please review this ticket and take the required action.',
      ticket,
      clientName,
      clientMobile,
      clientEmail,
      deskLink,
    });
  }

  function notifyEmployeeChannel(channel, title, message, contactInfo) {
    sendChannelNotification({
      channel,
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber || ticket.id,
      ticketSubject: ticket.description || ticket.category || 'Support Ticket',
      title,
      message,
      contactInfo,
      clientName,
      recipientId: selectedEmployee?.id || null,
      recipientName: employeeName,
      recipientRole: 'employee',
    })
      .then(() => {
        window.dispatchEvent(new CustomEvent('notifications-updated'));
        try {
          localStorage.setItem('ri_desk_notif_sync', String(Date.now()));
        } catch {}
      })
      .catch(() => {});
  }

  // Handle WhatsApp action
  function handleSendWhatsApp() {
    if (!canSend) return;
    if (!selectedEmployee && !assignment.isAssigned) return;
    const rawDigits = String(employeeMobile || '').replace(/\D/g, '');
    const waNumber = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
    if (!waNumber) {
      alert(`No valid mobile number available for ${employeeName}.`);
      return;
    }
    const message = buildMessageText();
    const summaryMsg = adminQuery.trim()
      ? adminQuery.trim()
      : `${adminName} sent a WhatsApp instruction for ${clientName}`;
    notifyEmployeeChannel(
      'whatsapp',
      `WhatsApp instruction from ${adminName} (#${ticket.ticketNumber || ticket.id})`,
      summaryMsg,
      employeeMobile || ''
    );
    const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  // Handle Email action
  function handleSendEmail() {
    if (!canSend) return;
    if (!selectedEmployee && !assignment.isAssigned) return;
    if (!employeeEmail) {
      alert(`No valid email address available for ${employeeName}.`);
      return;
    }
    const emailSubject = `RI-Desk Instruction - Ticket #${ticket.id}${
      ticket.category ? ` (${String(ticket.category).toUpperCase()})` : ''
    }`;
    const summaryMsg = adminQuery.trim()
      ? adminQuery.trim()
      : `${adminName} sent an Email instruction for ${clientName}`;
    notifyEmployeeChannel(
      'email',
      emailSubject,
      summaryMsg,
      employeeEmail || ''
    );
    const emailBody = buildAskEmailBody({
      recipientName: employeeName,
      messageHeading: 'Instruction',
      messageText:
        adminQuery.trim() ||
        `Please review Ticket #${ticket.id} and share an update on the progress.`,
      senderName: adminName,
      signatureLine: 'RI-Desk Administrator',
      ticket,
      clientName,
      clientMobile,
      clientEmail,
      deskLink,
    });

    const mailtoUrl = `mailto:${employeeEmail}?subject=${encodeURIComponent(
      emailSubject
    )}&body=${encodeURIComponent(emailBody)}`;
    window.location.href = mailtoUrl;
  }

  return (
    <div className="ask-emp-dialog-overlay" onClick={onClose}>
      <section
        className="ask-emp-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-emp-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ask-emp-dialog-header">
          <div className="ask-emp-header-left">
            <div className="ask-emp-header-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" strokeWidth={2.5} />
              </svg>
            </div>
            <div>
              <h2 id="ask-emp-dialog-title" className="ask-emp-title">
                Ask Employee For Help ?
              </h2>
            </div>
          </div>

          <button
            type="button"
            className="ask-emp-dialog-close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        {/* Dialog Body */}
        <div className="ask-emp-body">
          {/* Employee Selector (only needed when ticket is unassigned) */}
          {!assignment.isAssigned && (
            <div className="ask-emp-field">
              <label htmlFor="ask-emp-select" className="ask-emp-field-label">
                Choose Employee <span className="req">*</span>
              </label>
              <RoundedSelect
                id="ask-emp-select"
                className="ask-emp-select"
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                disabled={loadingEmployees || employeesList.length === 0}
              >
                {employeesList.filter(
                  (emp) => String(emp.status || 'active').trim().toLowerCase() !== 'inactive'
                ).length === 0 ? (
                  <option value="">No active employees found</option>
                ) : (
                  <option value="" disabled hidden>Select Employee</option>
                )}
                {employeesList
                  .filter(
                    (emp) => String(emp.status || 'active').trim().toLowerCase() !== 'inactive'
                  )
                  .map((emp) => (
                    <option key={emp.id} value={String(emp.id)}>
                      {emp.name}
                    </option>
                  ))}
              </RoundedSelect>
            </div>
          )}

          {/* Ticket & Client Summary Card */}
          <div className="ask-emp-summary-card">
            <div className="ask-emp-summary-header">
              <div className="ask-emp-summary-badges">
                <span className="ask-emp-ticket-id">#{ticket.id}</span>
                <span className="ask-emp-badge status">{ticket.status || 'open'}</span>
                <span className={`ask-emp-badge priority-${ticket.priority || 'medium'}`}>
                  {ticket.priority || 'medium'}
                </span>
                {ticket.category && (
                  <span className="ask-emp-badge category">
                    {ticket.category.toUpperCase()}
                  </span>
                )}
              </div>

              <div className="ask-emp-card-channels">
                <button
                  type="button"
                  className="ask-emp-card-channel-btn btn-wa"
                  onClick={handleSendWhatsApp}
                  disabled={!canSend}
                  aria-label={`Send WhatsApp to ${employeeName}`}
                  title={
                    canSend
                      ? `Open WhatsApp chat with ${employeeName} (${employeeMobile})`
                      : assignment.isAssigned
                      ? 'Enter a query first to enable WhatsApp'
                      : 'Choose an employee and enter a query first'
                  }
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                  </svg>
                </button>

                <button
                  type="button"
                  className="ask-emp-card-channel-btn btn-email"
                  onClick={handleSendEmail}
                  disabled={!canSend}
                  aria-label={`Send Email to ${employeeName}`}
                  title={
                    canSend
                      ? `Send Email to ${employeeName} (${employeeEmail})`
                      : assignment.isAssigned
                      ? 'Enter a query first to enable Email'
                      : 'Choose an employee and enter a query first'
                  }
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                    <polyline points="22,6 12,13 2,6" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="ask-emp-client-box">
              {assignment.isAssigned && (
                <div className="ask-emp-client-row">
                  <span className="ask-emp-lbl">Assigned To:</span>
                  <strong>{employeeName}</strong>
                </div>
              )}
              <div className="ask-emp-client-row">
                <span className="ask-emp-lbl">Client:</span>
                <strong>{clientName}</strong>
              </div>
              {clientMobile && (
                <div className="ask-emp-client-row">
                  <span className="ask-emp-lbl">Contact Mobile:</span>
                  <span>{clientMobile}</span>
                </div>
              )}
              {clientEmail && (
                <div className="ask-emp-client-row">
                  <span className="ask-emp-lbl">Email Address:</span>
                  <span>{clientEmail}</span>
                </div>
              )}
            </div>

            {ticket.description && (
              <div className="ask-emp-desc-box">
                <span className="ask-emp-desc-lbl">Description:</span>
                <span className="ask-emp-desc-val">{ticket.description}</span>
              </div>
            )}

            {ticket.transferNotes && (
              <div className="ask-emp-work-left-box">
                <span className="ask-emp-notes-lbl">Work Left:</span>
                <span className="ask-emp-notes-val">{ticket.transferNotes}</span>
              </div>
            )}
          </div>

          {/* Description / Query Box */}
          <div className="ask-emp-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="ask-emp-doubt-input" className="ask-emp-field-label">
                Query for {employeeName} <span className="req">*</span>
              </label>
              <span style={{ fontSize: '11px', color: adminQuery.length >= 250 ? '#dc2626' : '#64748b', fontWeight: 600 }}>
                {adminQuery.length}/250
              </span>
            </div>
            <textarea
              id="ask-emp-doubt-input"
              className="ask-emp-textarea"
              rows={3}
              maxLength={250}
              placeholder="Describe your query or doubt here (max 250 characters)..."
              value={adminQuery}
              onChange={(e) => setAdminQuery(e.target.value.slice(0, 250))}
            />
          </div>

          {/* Desk Link Box */}
          <div className="ask-emp-field">
            <label htmlFor="ask-emp-desk-link" className="ask-emp-field-label">
              Desk Link <span className="opt">(optional)</span>
            </label>
            <input
              id="ask-emp-desk-link"
              type="text"
              inputMode="url"
              className="ask-emp-input"
              placeholder="https://your-desk-url/tickets"
              value={deskLink}
              onChange={(e) => setDeskLink(e.target.value)}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="ask-emp-footer">
          <button
            type="button"
            className="ask-emp-close-btn"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </section>
    </div>
  );
}
