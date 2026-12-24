import { useEffect, useState, useCallback } from 'react';
import { getToken } from '../auth/authApi.js';
import { API_BASE } from '../../config/api.js';
import { createRealtimeSocket } from '../../utils/socketClient.js';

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

export default function TicketCommentsPanel({
  ticketId,
  onTicketActivity,
  canManage = true,
  isAdmin = false,
}) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [newComment, setNewComment] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [posting, setPosting] = useState(false);

  const loadComments = useCallback(
    async (isBackground = false) => {
      if (!ticketId) return;
      const token = getToken();
      if (!token) return;
      try {
        if (!isBackground) {
          setLoading(true);
          setError('');
        }
        const res = await fetch(`${API_BASE}/tickets/${encodeURIComponent(ticketId)}/comments`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          setComments(Array.isArray(data.comments) ? data.comments : []);
        }
      } catch (err) {
        if (!isBackground) {
          setError(err.message || 'Failed to load comments.');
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
    loadComments(false);
  }, [loadComments]);

  useEffect(() => {
    if (!ticketId) return undefined;
    const token = getToken();
    const socket = createRealtimeSocket(token);
    if (socket) {
      socket.emit('ticket:subscribe', ticketId);
      socket.on('ticket:comment', (payload) => {
        if (String(payload?.ticketId) !== String(ticketId) || !payload?.comment) return;
        if (payload.comment.isInternal && !isAdmin) return;
        setComments((prev) => {
          if (prev.some((c) => String(c.id) === String(payload.comment.id))) {
            return prev;
          }
          return [...prev, payload.comment];
        });
      });
    }

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadComments(true);
      }
    }, 10000);

    return () => {
      clearInterval(timer);
      if (socket) {
        socket.emit('ticket:unsubscribe', ticketId);
        socket.disconnect();
      }
    };
  }, [ticketId, isAdmin, loadComments]);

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
        setComments((prev) =>
          prev.some((c) => String(c.id) === String(data.comment.id))
            ? prev
            : [...prev, data.comment]
        );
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

      <div
        style={{
          background: '#ffffff',
          padding: '12px 14px',
          borderRadius: '10px',
          border: '1px solid #e2e8f0',
          boxSizing: 'border-box',
          minWidth: 0,
          maxWidth: '100%',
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
                      flexWrap: 'wrap',
                      gap: '4px 8px',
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
                  <div
                    style={{
                      fontSize: '13px',
                      color: '#1e293b',
                      whiteSpace: 'pre-wrap',
                      overflowWrap: 'anywhere',
                      wordBreak: 'break-word',
                    }}
                  >
                    {cmt.body}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canManage && (
          <form onSubmit={handlePostComment} style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', minWidth: 0 }}>
              <input
                type="text"
                maxLength={1000}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={
                  isInternalNote
                    ? 'Write a private internal note (staff only)...'
                    : 'Write a reply visible to client in Support Center...'
                }
                disabled={posting}
                style={{
                  flex: '1 1 180px',
                  minWidth: 0,
                  width: '100%',
                  boxSizing: 'border-box',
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
                  flexShrink: 0,
                  marginLeft: 'auto',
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
                <span>Private Internal Note (hidden from Client Support Center)</span>
              </label>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
