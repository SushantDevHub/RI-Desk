import { useEffect, useState, useCallback, useId } from 'react';
import { getToken } from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import DeleteConfirmDialog from '../../components/DeleteConfirmDialog.jsx';

function formatShortDate(iso) {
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

export default function TicketCommentsAndTrackingPanel({
  ticketId,
  onTicketActivity,
  canManage = true,
  isAdmin = false,
}) {
  const [comments, setComments] = useState([]);
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [newComment, setNewComment] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [posting, setPosting] = useState(false);

  const [revoking, setRevoking] = useState(false);
  const [showRevokeDialog, setShowRevokeDialog] = useState(false);
  const [revokeError, setRevokeError] = useState('');
  const [regenerating, setRegenerating] = useState(false);
  const [freshLinkInfo, setFreshLinkInfo] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const revokeTitleId = useId();

  const loadData = useCallback(
    async (isBackground = false) => {
      if (!ticketId) return;
      const token = getToken();
      if (!token) return;
      try {
        if (!isBackground) {
          setLoading(true);
          setError('');
        }
        const headers = { Authorization: `Bearer ${token}` };
        const [cmtRes, trkRes] = await Promise.all([
          fetch(`${API_BASE}/tickets/${encodeURIComponent(ticketId)}/comments`, { headers }),
          fetch(`${API_BASE}/tickets/${encodeURIComponent(ticketId)}/tracking`, { headers }),
        ]);

        if (cmtRes.ok) {
          const cmtData = await cmtRes.json().catch(() => ({}));
          setComments(Array.isArray(cmtData.comments) ? cmtData.comments : []);
        }
        if (trkRes.ok) {
          const trkData = await trkRes.json().catch(() => ({}));
          setTracking(trkData.tracking || null);
        }
      } catch (err) {
        if (!isBackground) {
          setError(err.message || 'Failed to load comments and tracking status.');
        }
      } finally {
        if (!isBackground) {
          setLoading(false);
        }
      }
    },
    [ticketId]
  );

  useEffect(() => {
    setFreshLinkInfo(null);
    setShowRevokeDialog(false);
    setRevokeError('');
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!ticketId) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData(true);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [ticketId, loadData]);

  async function handlePostComment(e) {
    e.preventDefault();
    const clean = newComment.trim();
    if (!clean) {
      setError('Please enter a comment before posting.');
      return;
    }
    try {
      setPosting(true);
      setError('');
      const res = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/comments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({ comment: clean, isInternal: isInternalNote }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to post comment.');
      }
      if (data.comment) {
        setComments((prev) => [...prev, data.comment]);
      }
      setNewComment('');
      setIsInternalNote(false);
      if (typeof onTicketActivity === 'function') {
        onTicketActivity();
      }
    } catch (err) {
      setError(err.message || 'Failed to post comment.');
    } finally {
      setPosting(false);
    }
  }

  async function handleRevokeLink() {
    try {
      setRevoking(true);
      setError('');
      setRevokeError('');
      const res = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/tracking/revoke`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
          body: JSON.stringify({ reason: 'Revoked from dashboard' }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to revoke tracking link.');
      }
      setTracking(data.tracking || null);
      setFreshLinkInfo(null);
      setShowRevokeDialog(false);
    } catch (err) {
      const msg = err.message || 'Failed to revoke tracking link.';
      setError(msg);
      setRevokeError(msg);
    } finally {
      setRevoking(false);
    }
  }

  async function handleRegenerateLink() {
    try {
      setRegenerating(true);
      setError('');
      const res = await fetch(
        `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/tracking/regenerate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getToken()}`,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate tracking link.');
      }
      const trackingPath =
        data.trackingPath || (data.secretCode ? `/track-ticket/${data.secretCode}` : '');
      const trackingUrl =
        trackingPath && typeof window !== 'undefined'
          ? `${window.location.origin}${trackingPath}`
          : data.trackingUrl || '';
      setTracking(data.tracking || null);
      setFreshLinkInfo({
        secretCode: data.secretCode || '',
        trackingUrl,
        expiresAt: data.trackingExpiresAt || data.tracking?.expiresAt || '',
        emailDelivery: data.emailDelivery || null,
      });
    } catch (err) {
      setError(err.message || 'Failed to generate tracking link.');
    } finally {
      setRegenerating(false);
    }
  }

  function handleCopy(key, val) {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
  }

  const statusBadgeStyle =
    tracking?.status === 'active'
      ? { color: '#047857', background: '#ecfdf5', border: '1px solid #a7f3d0' }
      : tracking?.status === 'revoked'
      ? { color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca' }
      : { color: '#475569', background: '#f1f5f9', border: '1px solid #cbd5e1' };

  const statusLabel =
    tracking?.status === 'active'
      ? 'Active'
      : tracking?.status === 'revoked'
      ? 'Revoked'
      : tracking?.status === 'expired'
      ? 'Expired'
      : 'Not Issued';

  return (
    <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {error && (
        <div
          role="alert"
          style={{
            padding: '8px 12px',
            borderRadius: '8px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '12.5px',
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      )}

      {/* Client Tracking Token Security Status & Revocation */}
      <div
        style={{
          background: '#f8fafc',
          padding: '12px 14px',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
              Public Tracking Link:
            </span>
            <span
              style={{
                ...statusBadgeStyle,
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '9999px',
              }}
            >
              {statusLabel}
            </span>
            {tracking?.expiresAt && tracking.status === 'active' && (
              <span style={{ fontSize: '12px', color: '#475569' }}>
                Expires {formatShortDate(tracking.expiresAt)}
              </span>
            )}
            {tracking?.revokedAt && tracking.status === 'revoked' && (
              <span style={{ fontSize: '12px', color: '#b91c1c' }}>
                Revoked {formatShortDate(tracking.revokedAt)}
                {tracking.revokedBy ? ` by ${tracking.revokedBy}` : ''}
              </span>
            )}
          </div>

          {canManage && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {tracking?.status === 'active' && (
                <button
                  type="button"
                  onClick={() => {
                    setRevokeError('');
                    setShowRevokeDialog(true);
                  }}
                  disabled={revoking || regenerating}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid #fecaca',
                    background: '#ffffff',
                    color: '#b91c1c',
                    cursor: revoking ? 'not-allowed' : 'pointer',
                  }}
                >
                  {revoking ? 'Revoking...' : 'Revoke Link'}
                </button>
              )}
              <button
                type="button"
                onClick={handleRegenerateLink}
                disabled={revoking || regenerating}
                style={{
                  padding: '4px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#1e293b',
                  cursor: regenerating ? 'not-allowed' : 'pointer',
                }}
              >
                {regenerating
                  ? 'Generating...'
                  : tracking?.status === 'active'
                  ? 'Regenerate Link'
                  : 'Generate Link'}
              </button>
            </div>
          )}
        </div>

        {canManage && freshLinkInfo && (
          <div
            style={{
              marginTop: '10px',
              padding: '10px 12px',
              borderRadius: '8px',
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              fontSize: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ fontWeight: 700, color: '#047857' }}>
              New public tracking URL (copy now — stored hashed only):
            </div>
            {freshLinkInfo.emailDelivery && (
              <div
                role="status"
                style={{
                  color:
                    freshLinkInfo.emailDelivery.status === 'sent'
                      ? '#047857'
                      : freshLinkInfo.emailDelivery.status === 'failed'
                      ? '#b91c1c'
                      : '#92400e',
                }}
              >
                {freshLinkInfo.emailDelivery.status === 'sent'
                  ? `Tracking link emailed to ${freshLinkInfo.emailDelivery.recipient}.`
                  : freshLinkInfo.emailDelivery.status === 'failed'
                  ? `Tracking link was not emailed: ${freshLinkInfo.emailDelivery.error || 'Email delivery failed.'}`
                  : freshLinkInfo.emailDelivery.reason === 'Channel disabled'
                  ? 'Email was not sent: enable this event and SMTP in notification settings.'
                  : `Email was not sent: ${freshLinkInfo.emailDelivery.reason || 'check notification and SMTP settings.'}`}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <code style={{ wordBreak: 'break-all', color: '#0f172a', fontWeight: 600 }}>
                {freshLinkInfo.trackingUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('url', freshLinkInfo.trackingUrl)}
                style={{
                  padding: '3px 8px',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  borderRadius: '5px',
                  border: '1px solid #6ee7b7',
                  background: '#ffffff',
                  color: '#047857',
                  cursor: 'pointer',
                }}
              >
                {copiedKey === 'url' ? 'Copied!' : 'Copy URL'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Client & Staff Comments Thread */}
      <div
        style={{
          background: '#ffffff',
          padding: '12px 14px',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '8px',
          }}
        >
          <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
            Comments ({comments.length})
          </span>
        </div>

        {loading ? (
          <div style={{ fontSize: '12.5px', color: '#64748b', padding: '6px 0' }}>
            Loading comments...
          </div>
        ) : comments.length === 0 ? (
          <div style={{ fontSize: '12.5px', color: '#64748b', padding: '4px 0 8px' }}>
            No comments yet.
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              maxHeight: '190px',
              overflowY: 'auto',
              marginBottom: '10px',
              paddingRight: '2px',
            }}
          >
            {comments.map((cmt) => {
              const isClient = cmt.authorRole === 'client';
              const isPrivate = Boolean(cmt.isInternal) && !isClient;
              return (
                <div
                  key={cmt.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: isPrivate ? '#fefce8' : isClient ? '#eff6ff' : '#f8fafc',
                    border: isPrivate
                      ? '1px solid #fde68a'
                      : isClient
                      ? '1px solid #bfdbfe'
                      : '1px solid #e2e8f0',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '4px',
                      fontSize: '11.5px',
                    }}
                  >
                    <strong style={{ color: '#0f172a' }}>
                      {cmt.authorName}{' '}
                      <span
                        style={{
                          fontWeight: 700,
                          color: isPrivate ? '#b45309' : isClient ? '#1d4ed8' : '#047857',
                          marginLeft: '4px',
                        }}
                      >
                        ({isPrivate ? 'Internal Note' : isClient ? 'Client' : cmt.authorRole === 'admin' ? 'Admin' : 'Employee'})
                      </span>
                    </strong>
                    <span style={{ color: '#64748b' }}>{formatShortDate(cmt.createdAt)}</span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
                    {cmt.body}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canManage && (
          <form onSubmit={handlePostComment} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <input
                type="text"
                maxLength={1000}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={
                  isInternalNote
                    ? 'Write a private internal note (staff only)...'
                    : 'Write a reply visible to client on tracking link...'
                }
                disabled={posting}
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '13px',
                  color: '#0f172a',
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                disabled={posting}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: isInternalNote ? '#b45309' : '#4f46e5',
                  color: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: posting ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {posting ? 'Saving...' : isInternalNote ? 'Save Note' : 'Add Comment'}
              </button>
            </div>
            {isAdmin && (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: '#475569',
                  fontWeight: 600,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={isInternalNote}
                  onChange={(e) => setIsInternalNote(e.target.checked)}
                  disabled={posting}
                />
                <span>Private Internal Note (hidden from client tracking URL)</span>
              </label>
            )}
          </form>
        )}
      </div>

      <DeleteConfirmDialog
        open={showRevokeDialog}
        usePortal
        titleId={revokeTitleId}
        title="Revoke Tracking Link?"
        finalTitle="Confirm Revoke Link"
        requiredWord="yes"
        confirmLabel="Yes, Revoke"
        finalConfirmLabel="Revoke Link"
        loadingLabel="Revoking..."
        error={revokeError}
        loading={revoking}
        onCancel={() => {
          if (!revoking) {
            setShowRevokeDialog(false);
            setRevokeError('');
          }
        }}
        onConfirm={handleRevokeLink}
        icon={(
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        )}
      >
        <p>
          Are you sure? The previous tracking link will become invalid immediately. If yes, continue and type <strong>yes</strong>.
        </p>
      </DeleteConfirmDialog>
    </div>
  );
}
