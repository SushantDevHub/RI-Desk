import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  fetchTrackedTicket,
  postTrackedTicketComment,
} from './raiseTicketApi.js';
import '../../styles/raise-ticket.css';

const TOKEN_FORMAT_REGEX = /^[A-Za-z0-9_-]{48}$/;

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

function getStatusPillStyle(status = '') {
  const norm = String(status || '').trim().toLowerCase();
  if (norm === 'resolved') {
    return {
      color: '#047857',
      background: '#ecfdf5',
      border: '1px solid #a7f3d0',
    };
  }
  if (norm === 'in-progress') {
    return {
      color: '#1d4ed8',
      background: '#eff6ff',
      border: '1px solid #bfdbfe',
    };
  }
  return {
    color: '#334155',
    background: '#f8fafc',
    border: '1px solid #cbd5e1',
  };
}

export default function TrackTicketPage() {
  const { token: paramToken } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const activeToken = String(
    paramToken || searchParams.get('token') || searchParams.get('code') || ''
  ).trim();

  const [manualCode, setManualCode] = useState(activeToken);
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(Boolean(activeToken));
  const [loadError, setLoadError] = useState('');
  const [loadErrorCode, setLoadErrorCode] = useState('');

  const [commentText, setCommentText] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [commentNotice, setCommentNotice] = useState('');

  const loadTicket = useCallback(
    async (isBackground = false) => {
      if (!activeToken) {
        setTicket(null);
        setLoading(false);
        setLoadError('');
        setLoadErrorCode('');
        return;
      }

      if (!TOKEN_FORMAT_REGEX.test(activeToken)) {
        setTicket(null);
        setLoading(false);
        setLoadError('Invalid tracking code. Please check your 48-character secret code.');
        setLoadErrorCode('INVALID_TOKEN_FORMAT');
        return;
      }

      try {
        if (!isBackground) {
          setLoading(true);
          setLoadError('');
          setLoadErrorCode('');
        }
        const data = await fetchTrackedTicket(activeToken);
        if (data?.ticket) {
          setTicket(data.ticket);
          if (!isBackground && !authorName && data.ticket.client) {
            setAuthorName(data.ticket.client);
          }
          setLoadError('');
          setLoadErrorCode('');
        }
      } catch (err) {
        if (!isBackground) {
          setTicket(null);
        }
        setLoadError(err.message || 'Unable to load ticket details.');
        setLoadErrorCode(err.code || '');
      } finally {
        if (!isBackground) {
          setLoading(false);
        }
      }
    },
    [activeToken]
  );

  useEffect(() => {
    setManualCode(activeToken);
    loadTicket(false);
  }, [activeToken, loadTicket]);

  // Smooth live refresh of ticket status and comments when visible
  useEffect(() => {
    if (!activeToken || !TOKEN_FORMAT_REGEX.test(activeToken)) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadTicket(true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [activeToken, loadTicket]);

  function handleLookupSubmit(e) {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!TOKEN_FORMAT_REGEX.test(trimmed)) {
      setLoadError('Please enter a valid 48-character secret code.');
      setLoadErrorCode('INVALID_TOKEN_FORMAT');
      return;
    }
    navigate(`/track-ticket/${encodeURIComponent(trimmed)}`);
  }

  async function handleCommentSubmit(e) {
    e.preventDefault();
    setCommentError('');
    setCommentNotice('');

    const cleanBody = commentText.trim();
    if (!cleanBody) {
      setCommentError('Please enter a comment before submitting.');
      return;
    }
    if (cleanBody.length > 1000) {
      setCommentError('Comment cannot exceed 1000 characters.');
      return;
    }

    try {
      setPostingComment(true);
      const data = await postTrackedTicketComment(activeToken, {
        comment: cleanBody,
        authorName: authorName.trim() || ticket?.client || 'Client',
      });

      if (data?.comment) {
        setTicket((prev) =>
          prev
            ? {
                ...prev,
                updatedAt: data.comment.createdAt,
                comments: [...(Array.isArray(prev.comments) ? prev.comments : []), data.comment],
              }
            : prev
        );
      }
      setCommentText('');
      setCommentNotice('Comment added successfully.');
      setTimeout(() => setCommentNotice(''), 2500);

      try {
        window.dispatchEvent(
          new CustomEvent('tickets-updated', { detail: { id: ticket?.id } })
        );
        localStorage.setItem('tickets_last_sync', String(Date.now()));
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('ri_desk_tickets_sync');
          ch.postMessage({ updatedAt: Date.now() });
          ch.close();
        }
      } catch {
        // Ignore cross-tab sync errors
      }
    } catch (err) {
      setCommentError(err.message || 'Failed to add comment.');
      if (err.code === 'TOKEN_REVOKED' || err.code === 'TOKEN_EXPIRED') {
        setLoadError(err.message);
        setLoadErrorCode(err.code);
      }
    } finally {
      setPostingComment(false);
    }
  }

  const comments = Array.isArray(ticket?.comments) ? ticket.comments : [];

  return (
    <div className="rt-page">
      <div className="rt-container">
        <div className="rt-nav-top">
          <Link to="/raise-ticket" className="rt-back-link">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            <span>Raise Support Ticket</span>
          </Link>
          <span className="rt-portal-badge">Ticket Tracker</span>
        </div>

        <div className="rt-card">
          <div className="rt-header" style={{ marginBottom: '20px' }}>
            <img
              src="/rambhiya-logo.png"
              alt="Rambhiya Infotech Logo"
              className="rt-brand-logo"
              onError={(e) => {
                e.currentTarget.src = '/img.jpg';
              }}
            />
            <h1 className="rt-title">Track Support Ticket</h1>
            <p className="rt-subtitle">
              View live complaint updates and share comments directly with our support team.
            </p>
          </div>

          {!activeToken && (
            <form onSubmit={handleLookupSubmit} className="rt-form">
              <div className="rt-field">
                <label className="rt-label" htmlFor="rt-secret-code-input">
                  <span>48-Character Secret Code <span className="rt-req">*</span></span>
                </label>
                <input
                  id="rt-secret-code-input"
                  type="text"
                  maxLength={48}
                  className={`rt-input ${loadError ? 'rt-input-error' : ''}`}
                  placeholder="Paste your 48-character secret code"
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value);
                    if (loadError) setLoadError('');
                  }}
                />
                {loadError && <span className="rt-field-err-text">{loadError}</span>}
              </div>
              <button type="submit" className="rt-btn-primary">
                View Complaint Details
              </button>
            </form>
          )}

          {activeToken && loading && (
            <div style={{ textAlign: 'center', padding: '28px 12px', color: '#475569', fontWeight: 600 }}>
              Loading complaint details...
            </div>
          )}

          {activeToken && !loading && loadError && (
            <div style={{ textAlign: 'center', padding: '12px 4px' }}>
              <div className="rt-alert rt-alert-error" role="alert" style={{ textAlign: 'left' }}>
                <div>
                  <strong>
                    {loadErrorCode === 'TOKEN_REVOKED'
                      ? 'Tracking Link Revoked'
                      : loadErrorCode === 'TOKEN_EXPIRED'
                      ? 'Tracking Link Expired'
                      : 'Unable to Open Ticket'}
                  </strong>
                  <div>{loadError}</div>
                </div>
              </div>
              <div className="rt-success-actions" style={{ marginTop: '18px' }}>
                <Link to="/track-ticket" className="rt-btn-secondary">
                  Enter Another Code
                </Link>
                <Link to="/raise-ticket" className="rt-btn-primary">
                  Raise New Ticket
                </Link>
              </div>
            </div>
          )}

          {activeToken && !loading && !loadError && ticket && (
            <div className="rt-track-content">
              <div className="rt-track-header-row">
                <div>
                  <span className="rt-ticket-id-label" style={{ display: 'block', marginBottom: '2px' }}>
                    Ticket #{ticket.id}
                  </span>
                  <h2 className="rt-track-subject">{ticket.subject}</h2>
                </div>
                <span className="rt-track-status-pill" style={getStatusPillStyle(ticket.status)}>
                  {ticket.statusLabel || ticket.status || 'Open'}
                </span>
              </div>

              <div className="rt-summary-box" style={{ marginTop: '14px' }}>
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Client</span>
                  <span className="rt-summary-val">{ticket.client || '—'}</span>
                </div>
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Category</span>
                  <span className="rt-summary-val">{ticket.category || '—'}</span>
                </div>
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Priority</span>
                  <span className="rt-summary-val" style={{ textTransform: 'capitalize' }}>
                    {ticket.priority || 'Medium'}
                  </span>
                </div>
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Assigned Staff</span>
                  <span className="rt-summary-val">{ticket.assignedTo || 'Pending Assignment'}</span>
                </div>
                {ticket.transactionId && (
                  <div className="rt-summary-row">
                    <span className="rt-summary-label">Transaction ID / UTR</span>
                    <span className="rt-summary-val">{ticket.transactionId}</span>
                  </div>
                )}
                {ticket.amount !== null && ticket.amount !== undefined && (
                  <div className="rt-summary-row">
                    <span className="rt-summary-label">Amount</span>
                    <span className="rt-summary-val">₹{Number(ticket.amount).toLocaleString('en-IN')}</span>
                  </div>
                )}
                {(ticket.providerName || ticket.operator) && (
                  <div className="rt-summary-row">
                    <span className="rt-summary-label">Provider / Operator</span>
                    <span className="rt-summary-val">{ticket.providerName || ticket.operator}</span>
                  </div>
                )}
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Raised On</span>
                  <span className="rt-summary-val">{formatDateTime(ticket.createdAt)}</span>
                </div>
                <div className="rt-summary-row">
                  <span className="rt-summary-label">Last Updated</span>
                  <span className="rt-summary-val">{formatDateTime(ticket.updatedAt)}</span>
                </div>
                {ticket.resolvedAt && (
                  <div className="rt-summary-row">
                    <span className="rt-summary-label">Resolved On</span>
                    <span className="rt-summary-val" style={{ color: '#047857' }}>
                      {formatDateTime(ticket.resolvedAt)}
                    </span>
                  </div>
                )}
                {ticket.tracking?.expiresAt && (
                  <div className="rt-summary-row">
                    <span className="rt-summary-label">Tracking Link Valid Until</span>
                    <span className="rt-summary-val">{formatDateTime(ticket.tracking.expiresAt)}</span>
                  </div>
                )}
              </div>

              <div className="rt-track-desc-box">
                <span className="rt-tracking-item-label">Complaint Description</span>
                <p className="rt-track-desc-text">{ticket.description || 'No description provided.'}</p>
                {typeof ticket.screenshot === 'string' &&
                  /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(ticket.screenshot.trim()) && (
                    <div style={{ marginTop: '10px' }}>
                      <img
                        src={ticket.screenshot.trim()}
                        alt="Ticket Attachment"
                        className="rt-track-screenshot"
                      />
                    </div>
                  )}
              </div>

              <div className="rt-comments-section">
                <div className="rt-comments-header">
                  <h3>Comments ({comments.length})</h3>
                  <button
                    type="button"
                    className="rt-copy-btn"
                    onClick={() => loadTicket(false)}
                  >
                    Refresh
                  </button>
                </div>

                {comments.length === 0 ? (
                  <div className="rt-comments-empty">
                    No comments yet. Add a comment below to update our support team.
                  </div>
                ) : (
                  <div className="rt-comments-list">
                    {comments.map((cmt) => {
                      const isStaff = cmt.authorRole === 'admin' || cmt.authorRole === 'employee';
                      return (
                        <div
                          key={cmt.id}
                          className={`rt-comment-card ${isStaff ? 'is-staff' : 'is-client'}`}
                        >
                          <div className="rt-comment-meta">
                            <span className="rt-comment-author">
                              {cmt.authorName}
                              <span className={`rt-comment-role ${isStaff ? 'role-staff' : 'role-client'}`}>
                                {cmt.authorRole === 'admin'
                                  ? 'Admin'
                                  : cmt.authorRole === 'employee'
                                  ? 'Support Staff'
                                  : 'Client'}
                              </span>
                            </span>
                            <span className="rt-comment-time">{formatDateTime(cmt.createdAt)}</span>
                          </div>
                          <p className="rt-comment-body">{cmt.body}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={handleCommentSubmit} className="rt-comment-form">
                  {commentError && (
                    <div className="rt-alert rt-alert-error" role="alert" style={{ marginBottom: '10px' }}>
                      <div>{commentError}</div>
                    </div>
                  )}
                  {commentNotice && (
                    <div className="rt-comment-notice" role="status">
                      {commentNotice}
                    </div>
                  )}
                  <div className="rt-field" style={{ marginBottom: '10px' }}>
                    <label className="rt-label" htmlFor="rt-comment-author">
                      <span>Your Name</span>
                    </label>
                    <input
                      id="rt-comment-author"
                      type="text"
                      maxLength={150}
                      className="rt-input"
                      placeholder="Your name"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      disabled={postingComment}
                    />
                  </div>
                  <div className="rt-field">
                    <label className="rt-label" htmlFor="rt-comment-body">
                      <span>Add Comment <span className="rt-req">*</span></span>
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748b' }}>
                        {commentText.length}/1000
                      </span>
                    </label>
                    <textarea
                      id="rt-comment-body"
                      rows={3}
                      maxLength={1000}
                      className="rt-input"
                      placeholder="Write a reply or follow-up details..."
                      value={commentText}
                      onChange={(e) => {
                        setCommentText(e.target.value);
                        if (commentError) setCommentError('');
                      }}
                      disabled={postingComment}
                    />
                  </div>
                  <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="submit"
                      className="rt-btn-primary"
                      disabled={postingComment}
                    >
                      {postingComment ? 'Posting...' : 'Post Comment'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>

        <footer className="rt-footer">
          <p>© {new Date().getFullYear()} Rambhiya Infotech. All rights reserved.</p>
          <p>Keep your 48-character tracking link private. It grants access to this ticket without login.</p>
        </footer>
      </div>
    </div>
  );
}
