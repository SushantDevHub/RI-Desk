import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  clearClientSupportSession,
  fetchClientSupportTicketDetail,
  fetchClientSupportTickets,
  getClientSupportSessionExpiry,
  getClientSupportToken,
  getStoredClientProfile,
  postClientSupportComment,
  requestClientSupportOtp,
  verifyClientSupportOtp,
} from './supportCenterApi.js';
import { createRealtimeSocket } from '../../utils/socketClient.js';
import { handleFormEnterKeyDown } from '../../utils/formNavigation.js';
import TicketTimeline from './TicketTimeline.jsx';
import TablePagination from '../../components/TablePagination.jsx';
import { getPaginationSlice } from '../../components/paginationUtils.js';

const CLIENT_CODE_REGEX = /^[a-zA-Z0-9._\-\/ #():&]{1,64}$/;
const SUPPORT_PAGE_SIZE = 10;

const DEFAULT_SUMMARY = { total: 0, open: 0, inProgress: 0, resolved: 0, closed: 0 };

function computeSummary(tickets = []) {
  return {
    total: tickets.length,
    open: tickets.filter((t) => String(t.status || '').toLowerCase() === 'open').length,
    inProgress: tickets.filter((t) => String(t.status || '').toLowerCase() === 'in-progress').length,
    resolved: tickets.filter((t) => String(t.status || '').toLowerCase() === 'resolved').length,
    closed: tickets.filter((t) => String(t.status || '').toLowerCase() === 'closed').length,
  };
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusClass(status) {
  const s = String(status || 'open').toLowerCase();
  if (s === 'resolved') return 'sc-pill sc-status-resolved';
  if (s === 'closed') return 'sc-pill sc-status-closed';
  if (s === 'in-progress') return 'sc-pill sc-status-progress';
  return 'sc-pill sc-status-open';
}

function priorityClass(priority) {
  const p = String(priority || 'low').toLowerCase();
  if (p === 'high' || p === 'urgent') return 'sc-pill sc-prio-high';
  if (p === 'medium') return 'sc-pill sc-prio-medium';
  return 'sc-pill sc-prio-low';
}

function currentStageLabel(ticket) {
  const stages = Array.isArray(ticket?.timeline) ? ticket.timeline : [];
  const current = stages.find((s) => s.state === 'current');
  if (current) return current.label;
  const completed = [...stages].reverse().find((s) => s.state === 'completed');
  return completed?.label || 'Ticket Raised';
}

function maskMobile(mobile) {
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `${digits.slice(0, 2)}••••${digits.slice(6)}` : mobile || '';
}

export default function LiveTicketTracker({
  sessionClient,
  onSessionChange,
  onRaiseTicket,
  initialTicketId = '',
}) {
  const [client, setClient] = useState(() => sessionClient || getStoredClientProfile());
  const [verifiedToken, setVerifiedToken] = useState(() => getClientSupportToken());

  const [clientCode, setClientCode] = useState(() => sessionClient?.clientCode || '');
  const [mobileNumber, setMobileNumber] = useState(() => sessionClient?.mobileNumber || '');
  const [otp, setOtp] = useState('');
  const [otpStep, setOtpStep] = useState('credentials');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpMessage, setOtpMessage] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpFieldErrors, setOtpFieldErrors] = useState({});
  const [resendCooldown, setResendCooldown] = useState(0);
  const authFormRef = useRef(null);

  const [tickets, setTickets] = useState([]);
  const [summary, setSummary] = useState(DEFAULT_SUMMARY);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ticketPage, setTicketPage] = useState(1);

  const [selectedTicketId, setSelectedTicketId] = useState(initialTicketId || '');
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [commentText, setCommentText] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentNotice, setCommentNotice] = useState('');
  const [commentError, setCommentError] = useState('');

  const [socketState, setSocketState] = useState('disconnected');
  const [liveUpdateBanner, setLiveUpdateBanner] = useState('');
  const selectedIdRef = useRef(selectedTicketId);
  selectedIdRef.current = selectedTicketId;
  const socketRef = useRef(null);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  const handleAuthExpired = useCallback(
    (message = 'Session expired. Please verify again.') => {
      clearClientSupportSession();
      setVerifiedToken('');
      setClient(null);
      setTickets([]);
      setSummary(DEFAULT_SUMMARY);
      setSelectedTicket(null);
      setSelectedTicketId('');
      setOtp('');
      setOtpStep('credentials');
      setOtpMessage('');
      setOtpError(message);
      onSessionChange?.(null);
    },
    [onSessionChange]
  );

  const handleAuthExpiredRef = useRef(handleAuthExpired);
  handleAuthExpiredRef.current = handleAuthExpired;

  // Automatically enforce the 1-hour client OTP session window across timers, tab wake, and sibling tabs
  useEffect(() => {
    if (!verifiedToken) return undefined;

    const enforceExpiry = () => {
      const expiresAtMs = getClientSupportSessionExpiry();
      if (!expiresAtMs || Date.now() >= expiresAtMs) {
        handleAuthExpired('Your 1-hour session has expired. Please verify with OTP again.');
        return 0;
      }
      return expiresAtMs - Date.now();
    };

    const remainingMs = enforceExpiry();
    if (remainingMs <= 0) return undefined;

    const timeoutId = window.setTimeout(() => {
      handleAuthExpired('Your 1-hour session has expired. Please verify with OTP again.');
    }, Math.min(remainingMs, 2147483647));

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        enforceExpiry();
      }
    };

    const handleStorageChange = (event) => {
      if (event.key === 'ri_support_client_token' || event.key === 'ri_support_client_expires_at') {
        const activeToken = getClientSupportToken();
        if (!activeToken) {
          handleAuthExpired('Your session ended. Please verify with OTP again.');
        }
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [verifiedToken, handleAuthExpired]);

  const loadTickets = useCallback(
    async ({ silent = false } = {}) => {
      if (!getClientSupportToken()) return;
      if (!silent) {
        setLoadingTickets(true);
        setDashboardError('');
      }
      try {
        const data = await fetchClientSupportTickets();
        const nextTickets = Array.isArray(data.tickets) ? data.tickets : [];
        setTickets(nextTickets);
        setSummary(data.summary || computeSummary(nextTickets));
        if (data.client) {
          setClient(data.client);
          onSessionChange?.(data.client);
        }
        if (selectedIdRef.current) {
          const match = nextTickets.find((t) => String(t.id) === String(selectedIdRef.current));
          if (match) setSelectedTicket(match);
        }
      } catch (err) {
        if (err?.code === 'CLIENT_AUTH_EXPIRED') {
          handleAuthExpired(err.message);
          return;
        }
        if (!silent) setDashboardError(err.message || 'Unable to load tickets.');
      } finally {
        if (!silent) setLoadingTickets(false);
      }
    },
    [handleAuthExpired, onSessionChange]
  );

  useEffect(() => {
    if (verifiedToken) loadTickets({ silent: false });
  }, [verifiedToken, loadTickets]);

  const openTicketDetails = useCallback(
    async (ticket) => {
      const targetId = typeof ticket === 'string' ? ticket : ticket?.id;
      if (!targetId) return;

      setSelectedTicketId(targetId);
      if (typeof ticket === 'object' && ticket) setSelectedTicket(ticket);
      setDetailLoading(true);
      setDetailError('');
      setCommentNotice('');
      setCommentError('');

      try {
        const data = await fetchClientSupportTicketDetail(targetId);
        if (data.ticket) {
          setSelectedTicket(data.ticket);
          setTickets((prev) =>
            prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
          );
        }
      } catch (err) {
        if (err?.code === 'CLIENT_AUTH_EXPIRED') {
          handleAuthExpired(err.message);
          return;
        }
        setDetailError(err.message || 'Failed to load ticket details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [handleAuthExpired]
  );

  useEffect(() => {
    if (!verifiedToken) {
      setSocketState('disconnected');
      return undefined;
    }

    setSocketState('connecting');
    const socket = createRealtimeSocket(verifiedToken);
    socketRef.current = socket;
    if (!socket) {
      setSocketState('disconnected');
      return undefined;
    }

    const flashUpdate = (label) => {
      setLiveUpdateBanner(label);
      window.setTimeout(() => {
        setLiveUpdateBanner((curr) => (curr === label ? '' : curr));
      }, 4000);
    };

    const upsertTicket = (incoming) => {
      if (!incoming?.id) return;
      setTickets((prev) => {
        const exists = prev.some((t) => String(t.id) === String(incoming.id));
        const next = exists
          ? prev.map((t) => (String(t.id) === String(incoming.id) ? incoming : t))
          : [incoming, ...prev];
        setSummary(computeSummary(next));
        return next;
      });
      if (String(selectedIdRef.current) === String(incoming.id)) {
        setSelectedTicket(incoming);
      }
    };

    const onConnect = () => {
      setSocketState('connected');
      if (selectedIdRef.current) socket.emit('ticket:subscribe', selectedIdRef.current);
    };
    const onDisconnect = () => {
      setSocketState('disconnected');
      const expiresAtMs = getClientSupportSessionExpiry();
      if (expiresAtMs && Date.now() >= expiresAtMs) {
        handleAuthExpiredRef.current('Your 1-hour session has expired. Please verify with OTP again.');
      }
    };
    const onConnectError = (err) => {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('expired') || msg.includes('invalid')) {
        handleAuthExpiredRef.current('Your 1-hour session has expired. Please verify with OTP again.');
        return;
      }
      setSocketState('connecting');
    };
    const onTicketCreated = (payload) => {
      if (!payload?.ticket) return;
      upsertTicket(payload.ticket);
      flashUpdate(`New ticket #${payload.ticket.id}`);
    };
    const onTicketUpdated = (payload) => {
      if (!payload?.ticket) return;
      upsertTicket(payload.ticket);
      flashUpdate(`Updated #${payload.ticket.id}`);
    };
    const onTicketComment = (payload) => {
      const targetId = payload?.ticketId || payload?.ticket?.id;
      if (!targetId) return;
      if (payload.ticket) {
        upsertTicket(payload.ticket);
      } else if (payload.comment && String(selectedIdRef.current) === String(targetId)) {
        setSelectedTicket((prev) => {
          if (!prev) return prev;
          const existing = Array.isArray(prev.comments) ? prev.comments : [];
          if (existing.some((c) => String(c.id) === String(payload.comment.id))) return prev;
          return { ...prev, comments: [...existing, payload.comment], commentsCount: existing.length + 1 };
        });
      }
      flashUpdate(`New reply on #${targetId}`);
    };
    const onTicketDeleted = (payload) => {
      if (!payload?.ticketId) return;
      setTickets((prev) => {
        const next = prev.filter((t) => String(t.id) !== String(payload.ticketId));
        setSummary(computeSummary(next));
        return next;
      });
      if (String(selectedIdRef.current) === String(payload.ticketId)) {
        setSelectedTicketId('');
        setSelectedTicket(null);
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('ticket:created', onTicketCreated);
    socket.on('ticket:updated', onTicketUpdated);
    socket.on('ticket:comment', onTicketComment);
    socket.on('ticket:deleted', onTicketDeleted);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('ticket:created', onTicketCreated);
      socket.off('ticket:updated', onTicketUpdated);
      socket.off('ticket:comment', onTicketComment);
      socket.off('ticket:deleted', onTicketDeleted);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [verifiedToken]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || socketState !== 'connected' || !selectedTicketId) return undefined;
    socket.emit('ticket:subscribe', selectedTicketId);
    return () => {
      socket.emit('ticket:unsubscribe', selectedTicketId);
    };
  }, [selectedTicketId, socketState]);

  function clearOtpFieldError(field) {
    if (otpFieldErrors[field]) {
      setOtpFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (otpError) setOtpError('');
  }

  function handleOtpFieldBlur(field) {
    if (field === 'clientCode') {
      const cleanCode = clientCode.trim();
      if (cleanCode && !CLIENT_CODE_REGEX.test(cleanCode)) {
        setOtpFieldErrors((prev) => ({
          ...prev,
          clientCode: 'Please enter a valid Client Code.',
        }));
      }
    } else if (field === 'mobileNumber') {
      const cleanMobile = mobileNumber.replace(/\D/g, '');
      if (cleanMobile && cleanMobile.length !== 10) {
        setOtpFieldErrors((prev) => ({
          ...prev,
          mobileNumber: 'Enter a valid 10-digit mobile number.',
        }));
      }
    } else if (field === 'otp') {
      const cleanOtp = otp.trim();
      if (cleanOtp && !/^\d{6}$/.test(cleanOtp)) {
        setOtpFieldErrors((prev) => ({
          ...prev,
          otp: 'OTP must be 6 digits.',
        }));
      }
    }
  }

  async function handleRequestOtp(e) {
    if (e) e.preventDefault();
    setOtpError('');
    setOtpMessage('');

    const cleanCode = clientCode.trim();
    const cleanMobile = mobileNumber.replace(/\D/g, '').slice(-10);
    const errors = {};

    if (!cleanCode) {
      errors.clientCode = 'Client Code is required.';
    } else if (!CLIENT_CODE_REGEX.test(cleanCode)) {
      errors.clientCode = 'Please enter a valid Client Code.';
    }

    if (!cleanMobile) {
      errors.mobileNumber = 'Mobile number is required.';
    } else if (!/^\d{10}$/.test(cleanMobile)) {
      errors.mobileNumber = 'Enter a valid 10-digit mobile number.';
    }

    if (Object.keys(errors).length > 0) {
      setOtpFieldErrors(errors);
      setOtpError(Object.values(errors)[0]);
      const firstSelector = errors.clientCode ? '#sc-client-code' : '#sc-client-mobile';
      authFormRef.current?.querySelector(firstSelector)?.focus();
      return;
    }

    setOtpFieldErrors({});
    setOtpSending(true);
    try {
      await requestClientSupportOtp({ clientCode: cleanCode, mobileNumber: cleanMobile });
      setMobileNumber(cleanMobile);
      setOtpStep('otp');
      setOtp('');
      setOtpMessage('6-digit OTP sent to registered channels.');
      setResendCooldown(60);
    } catch (err) {
      setOtpError(err.message || 'Unable to send OTP.');
    } finally {
      setOtpSending(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setOtpError('');
    const cleanOtp = otp.trim();
    if (!cleanOtp) {
      setOtpFieldErrors({ otp: 'Verification OTP is required.' });
      setOtpError('Verification OTP is required.');
      authFormRef.current?.querySelector('#sc-otp-input')?.focus();
      return;
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      setOtpFieldErrors({ otp: 'Please enter the 6-digit OTP.' });
      setOtpError('Please enter the 6-digit OTP.');
      authFormRef.current?.querySelector('#sc-otp-input')?.focus();
      return;
    }

    setOtpFieldErrors({});
    setOtpVerifying(true);
    try {
      const data = await verifyClientSupportOtp({
        clientCode: clientCode.trim(),
        mobileNumber: mobileNumber.replace(/\D/g, '').slice(-10),
        otp: cleanOtp,
      });
      setClient(data.client);
      setVerifiedToken(data.token);
      setOtp('');
      setOtpMessage('');
      onSessionChange?.(data.client);
    } catch (err) {
      setOtpFieldErrors({ otp: err.message || 'Invalid OTP.' });
      setOtpError(err.message || 'Invalid OTP.');
    } finally {
      setOtpVerifying(false);
    }
  }

  async function handleSubmitComment(e) {
    e.preventDefault();
    if (!selectedTicket?.id) return;
    const clean = commentText.trim();
    if (!clean) {
      setCommentError('Please enter a message before sending.');
      return;
    }
    if (clean.length > 250) {
      setCommentError('Comment cannot exceed 250 characters.');
      return;
    }

    setCommentSubmitting(true);
    setCommentError('');
    setCommentNotice('');
    try {
      const res = await postClientSupportComment(selectedTicket.id, clean);
      setCommentText('');
      setCommentNotice('Sent');
      if (res.comment) {
        setSelectedTicket((prev) => {
          if (!prev) return prev;
          const existing = Array.isArray(prev.comments) ? prev.comments : [];
          if (existing.some((c) => String(c.id) === String(res.comment.id))) return prev;
          return { ...prev, comments: [...existing, res.comment], commentsCount: existing.length + 1 };
        });
      }
      await loadTickets({ silent: true });
    } catch (err) {
      if (err?.code === 'CLIENT_AUTH_EXPIRED') {
        handleAuthExpired(err.message);
        return;
      }
      setCommentError(err.message || 'Failed to send.');
    } finally {
      setCommentSubmitting(false);
    }
  }

  function handleExitClientSession() {
    clearClientSupportSession();
    setVerifiedToken('');
    setClient(null);
    setTickets([]);
    setSummary(DEFAULT_SUMMARY);
    setSelectedTicket(null);
    setSelectedTicketId('');
    setOtpStep('credentials');
    setOtp('');
    setOtpMessage('');
    setOtpError('');
    onSessionChange?.(null);
  }

  useEffect(() => {
    setTicketPage(1);
  }, [searchQuery, statusFilter]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      const st = String(ticket.status || 'open').toLowerCase();
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        String(ticket.id || '').toLowerCase().includes(q) ||
        String(ticket.subject || '').toLowerCase().includes(q) ||
        String(ticket.category || '').toLowerCase().includes(q) ||
        String(ticket.assignedTo || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, searchQuery, statusFilter]);

  const {
    safePage: safeTicketPage,
    totalPages: ticketTotalPages,
    pagedItems: paginatedTickets,
  } = getPaginationSlice(filteredTickets, ticketPage, SUPPORT_PAGE_SIZE);

  // ── 1. OTP Verification Card ──
  if (!verifiedToken) {
    return (
      <div className="sc-card sc-auth-card">
        <div className="sc-auth-head">
          <div className="sc-icon-badge" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9" />
              <path d="M7.8 4.7a6.14 6.14 0 0 0-.8 7.5" />
              <circle cx="12" cy="9" r="2" />
              <path d="M16.2 4.8c2 2 2.26 5.11.8 7.47" />
              <path d="M19.1 1.9a9.96 9.96 0 0 1 0 14.1" />
              <path d="M9.5 18h5" />
              <path d="m8 22 4-11 4 11" />
            </svg>
          </div>
          <div>
            <h2 className="sc-title">Track Live Ticket</h2>
            <p className="sc-subtitle">Verify with Client Code & mobile OTP</p>
          </div>
        </div>

        {otpError && <div className="sc-banner sc-banner-err" role="alert">{otpError}</div>}
        {otpMessage && <div className="sc-banner sc-banner-info" role="status">{otpMessage}</div>}

        {otpStep === 'credentials' ? (
          <form
            ref={authFormRef}
            className="sc-form"
            onSubmit={handleRequestOtp}
            onKeyDown={handleFormEnterKeyDown}
            noValidate
          >
            <div className="sc-grid-2">
              <div className="sc-field">
                <label className="sc-label" htmlFor="sc-client-code">Client Code</label>
                <input
                  id="sc-client-code"
                  type="text"
                  maxLength={64}
                  className={`sc-input ${otpFieldErrors.clientCode ? 'sc-input-error' : ''}`}
                  placeholder="e.g. CL284"
                  value={clientCode}
                  onChange={(e) => {
                    setClientCode(e.target.value.toUpperCase());
                    clearOtpFieldError('clientCode');
                  }}
                  onBlur={() => handleOtpFieldBlur('clientCode')}
                  autoComplete="username"
                  autoCapitalize="characters"
                  autoFocus
                  disabled={otpSending}
                  required
                />
                {otpFieldErrors.clientCode && (
                  <span className="sc-field-err">{otpFieldErrors.clientCode}</span>
                )}
              </div>

              <div className="sc-field">
                <label className="sc-label" htmlFor="sc-client-mobile">Mobile Number</label>
                <input
                  id="sc-client-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  className={`sc-input ${otpFieldErrors.mobileNumber ? 'sc-input-error' : ''}`}
                  placeholder="10-digit mobile"
                  value={mobileNumber}
                  onChange={(e) => {
                    setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                    clearOtpFieldError('mobileNumber');
                  }}
                  onBlur={() => handleOtpFieldBlur('mobileNumber')}
                  autoComplete="tel"
                  disabled={otpSending}
                  required
                />
                {otpFieldErrors.mobileNumber && (
                  <span className="sc-field-err">{otpFieldErrors.mobileNumber}</span>
                )}
              </div>
            </div>

            <button type="submit" className="sc-btn sc-btn-primary sc-btn-full" disabled={otpSending}>
              {otpSending ? 'Sending OTP...' : 'Send OTP'}
            </button>
          </form>
        ) : (
          <form
            ref={authFormRef}
            className="sc-form"
            onSubmit={handleVerifyOtp}
            onKeyDown={handleFormEnterKeyDown}
            noValidate
          >
            <div className="sc-otp-target">
              <span><strong>{clientCode.trim()}</strong> · {maskMobile(mobileNumber)}</span>
              <button
                type="button"
                className="sc-link-btn"
                onClick={() => {
                  setOtpStep('credentials');
                  setOtp('');
                  setOtpError('');
                  setOtpMessage('');
                  setOtpFieldErrors({});
                }}
              >
                Change
              </button>
            </div>

            <div className="sc-field">
              <label className="sc-label" htmlFor="sc-otp-input">Verification OTP</label>
              <input
                id="sc-otp-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                className={`sc-input sc-otp-input ${otpFieldErrors.otp ? 'sc-input-error' : ''}`}
                placeholder="••••••"
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                  clearOtpFieldError('otp');
                }}
                onBlur={() => handleOtpFieldBlur('otp')}
                autoFocus
                disabled={otpVerifying}
                required
              />
              {otpFieldErrors.otp && (
                <span className="sc-field-err">{otpFieldErrors.otp}</span>
              )}
            </div>

            <div className="sc-btn-row">
              <button
                type="button"
                className="sc-btn sc-btn-ghost"
                disabled={otpSending || resendCooldown > 0}
                onClick={() => handleRequestOtp()}
              >
                {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend OTP'}
              </button>
              <button
                type="submit"
                className="sc-btn sc-btn-primary"
                disabled={otpVerifying}
              >
                {otpVerifying ? 'Verifying...' : 'Verify & Continue'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  // ── 2. Ticket Detail View ──
  if (selectedTicketId && selectedTicket) {
    const publicComments = Array.isArray(selectedTicket.comments) ? selectedTicket.comments : [];

    return (
      <div className="sc-stack sc-animate-in">
        <div className="sc-detail-bar">
          <button
            type="button"
            className="sc-btn sc-btn-ghost"
            onClick={() => {
              setSelectedTicketId('');
              setSelectedTicket(null);
              setDetailError('');
            }}
          >
            ← Back to Tickets
          </button>

          <span className={`sc-live-pill is-${socketState}`}>
            <span className="sc-live-dot" aria-hidden="true" />
            {socketState === 'connected' ? 'Live' : socketState === 'connecting' ? 'Connecting' : 'Syncing'}
          </span>
        </div>

        {liveUpdateBanner && <div className="sc-banner sc-banner-ok" role="status">{liveUpdateBanner}</div>}
        {detailError && <div className="sc-banner sc-banner-err" role="alert">{detailError}</div>}

        <div className="sc-card">
          <div className="sc-detail-head">
            <div>
              <div className="sc-tags">
                <span className="sc-pill sc-id-pill">#{selectedTicket.id}</span>
                <span className={statusClass(selectedTicket.status)}>
                  {selectedTicket.statusLabel || selectedTicket.status}
                </span>
                <span className={priorityClass(selectedTicket.priority)}>
                  {String(selectedTicket.priority || 'low').toUpperCase()}
                </span>
              </div>
              <h3 className="sc-detail-title">
                {selectedTicket.subject || selectedTicket.category || 'Support Ticket'}
              </h3>
            </div>
            <div className="sc-dates">
              <span>{formatDateTime(selectedTicket.createdAt)}</span>
              {detailLoading && <span className="sc-muted">Syncing...</span>}
            </div>
          </div>

          <div className="sc-meta-row">
            <div>
              <span className="sc-meta-k">Category</span>
              <span className="sc-meta-v">{selectedTicket.category || 'General'}</span>
            </div>
            <div>
              <span className="sc-meta-k">Assigned</span>
              <span className="sc-meta-v">{selectedTicket.assignedTo || 'Unassigned'}</span>
            </div>
            <div>
              <span className="sc-meta-k">Client</span>
              <span className="sc-meta-v">
                {selectedTicket.companyName || selectedTicket.client || client?.companyName || client?.name}
              </span>
            </div>
            {selectedTicket.transactionId && (
              <div>
                <span className="sc-meta-k">Txn ID</span>
                <span className="sc-meta-v">{selectedTicket.transactionId}</span>
              </div>
            )}
            {selectedTicket.amount !== null && selectedTicket.amount !== undefined && selectedTicket.amount !== '' && (
              <div>
                <span className="sc-meta-k">Amount</span>
                <span className="sc-meta-v">₹{selectedTicket.amount}</span>
              </div>
            )}
          </div>

          {selectedTicket.description && (
            <p className="sc-desc-box">{selectedTicket.description}</p>
          )}
        </div>

        <TicketTimeline timeline={selectedTicket.timeline} />

        <div className="sc-card">
          <h4 className="sc-section-title" style={{ marginBottom: 12 }}>
            Comments ({publicComments.length})
          </h4>

          {publicComments.length === 0 ? (
            <p className="sc-muted" style={{ marginBottom: 12 }}>No comments yet.</p>
          ) : (
            <div className="sc-comments">
              {publicComments.map((c) => {
                const isClient = c.authorRole === 'client';
                return (
                  <div key={c.id} className={`sc-comment ${isClient ? 'is-client' : ''}`}>
                    <div className="sc-comment-meta">
                      <strong>{c.authorName || (isClient ? 'You' : 'Support')}</strong>
                      <span>{formatDateTime(c.createdAt)}</span>
                    </div>
                    <p>{c.body}</p>
                  </div>
                );
              })}
            </div>
          )}

          <form className="sc-form" onSubmit={handleSubmitComment}>
            <textarea
              id="sc-reply-textarea"
              className="sc-textarea"
              rows={2}
              maxLength={250}
              placeholder="Write a reply..."
              value={commentText}
              onChange={(e) => {
                setCommentText(e.target.value);
                if (commentError) setCommentError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit?.();
                }
              }}
              disabled={commentSubmitting}
            />
            {commentError && <div className="sc-banner sc-banner-err">{commentError}</div>}
            <div className="sc-reply-bar">
              <span className="sc-muted">{commentNotice || `${commentText.length}/250`}</span>
              <button
                type="submit"
                className="sc-btn sc-btn-primary"
                disabled={commentSubmitting}
              >
                {commentSubmitting ? 'Sending...' : 'Send'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ── 3. Client Ticket Dashboard ──
  return (
    <div className="sc-stack sc-animate-in">
      <div className="sc-card sc-client-bar">
        <div className="sc-client-id">
          <div className="sc-avatar" aria-hidden="true">
            {(client?.companyName || client?.name || 'C').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="sc-tags">
              <strong>{client?.companyName || client?.name}</strong>
              <span className="sc-pill sc-pill-indigo">{client?.clientCode}</span>
              <span className={`sc-live-pill is-${socketState}`}>
                <span className="sc-live-dot" aria-hidden="true" />
                {socketState === 'connected' ? 'Live' : 'Sync'}
              </span>
            </div>
          </div>
        </div>

        <div className="sc-actions">
          {typeof onRaiseTicket === 'function' && (
            <button type="button" className="sc-btn sc-btn-primary" onClick={onRaiseTicket}>
              + Raise Ticket
            </button>
          )}
          <button type="button" className="sc-btn sc-btn-danger" onClick={handleExitClientSession}>
            Switch Client
          </button>
        </div>
      </div>

      {liveUpdateBanner && <div className="sc-banner sc-banner-ok" role="status">{liveUpdateBanner}</div>}

      <div className="sc-stats" role="region" aria-label="Ticket summary filters">
        {[
          { key: 'all', label: 'All', num: summary.total, accent: '#4f46e5', bg: '#f5f3ff' },
          { key: 'open', label: 'Open', num: summary.open, accent: '#d97706', bg: '#fffbeb' },
          { key: 'in-progress', label: 'In Progress', num: summary.inProgress, accent: '#0891b2', bg: '#ecfeff' },
          { key: 'resolved', label: 'Resolved', num: summary.resolved, accent: '#059669', bg: '#ecfdf5' },
          { key: 'closed', label: 'Closed', num: summary.closed, accent: '#475569', bg: '#f8fafc' },
        ].map((stat) => {
          const isSelected = statusFilter === stat.key;
          const toggleStat = () => {
            setStatusFilter((prev) =>
              stat.key === 'all' ? 'all' : prev === stat.key ? 'all' : stat.key
            );
          };
          return (
            <div
              key={stat.key}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${stat.label}: ${stat.num} tickets. Filter list.`}
              className={`sc-stat ${isSelected ? 'active' : ''}`}
              style={{ '--accent': stat.accent, '--accent-bg': stat.bg }}
              onClick={toggleStat}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleStat();
                }
              }}
            >
              <div className="sc-stat-label">{stat.label}</div>
              <div className="sc-stat-num">{stat.num}</div>
            </div>
          );
        })}
      </div>

      <div className="sc-card sc-filter-bar">
        <input
          type="search"
          className="sc-input sc-search"
          placeholder="Search ticket ID, subject, category..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Search client tickets"
        />
      </div>

      {dashboardError && <div className="sc-banner sc-banner-err" role="alert">{dashboardError}</div>}

      {loadingTickets && tickets.length === 0 ? (
        <div className="sc-card sc-empty">Loading tickets...</div>
      ) : filteredTickets.length === 0 ? (
        <div className="sc-card sc-empty">
          <strong>No tickets found</strong>
          {tickets.length === 0 && typeof onRaiseTicket === 'function' && (
            <button type="button" className="sc-btn sc-btn-primary" onClick={onRaiseTicket}>
              Raise Support Ticket
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="sc-list">
          {paginatedTickets.map((ticket) => (
            <article key={ticket.id} className="sc-card sc-ticket-row">
              <div className="sc-ticket-info">
                <div className="sc-tags">
                  <span className="sc-pill sc-id-pill">#{ticket.id}</span>
                  <span className={statusClass(ticket.status)}>{ticket.statusLabel || ticket.status}</span>
                  <span className="sc-pill sc-pill-indigo">{currentStageLabel(ticket)}</span>
                </div>
                <h4 className="sc-ticket-title">
                  {ticket.subject || ticket.category || 'Support Request'}
                </h4>
                <div className="sc-ticket-meta">
                  <span>{ticket.assignedTo || 'Unassigned'}</span>
                  <span>·</span>
                  <span>{formatDateTime(ticket.createdAt)}</span>
                  {ticket.commentsCount > 0 && (
                    <>
                      <span>·</span>
                      <span>{ticket.commentsCount} {ticket.commentsCount === 1 ? 'reply' : 'replies'}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="sc-btn sc-btn-primary"
                onClick={() => openTicketDetails(ticket)}
              >
                View Details
              </button>
            </article>
          ))}
        </div>
        {ticketTotalPages > 1 && (
          <div className="sc-card sc-pagination-card">
            <TablePagination
              currentPage={safeTicketPage}
              totalPages={ticketTotalPages}
              onPageChange={setTicketPage}
              compact={true}
            />
          </div>
        )}
        </>
      )}
    </div>
  );
}
