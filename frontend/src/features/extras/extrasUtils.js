import { useEffect } from 'react';

/**
 * Formats an ISO date string into a concise timestamp for Extras settings headers.
 */
export function formatUpdatedTime(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

/**
 * Automatically clears a transient status banner after `delayMs`.
 */
export function useAutoDismissMessage(message, clearMessage, delayMs = 2000) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => clearMessage(), delayMs);
    return () => window.clearTimeout(timer);
  }, [message, clearMessage, delayMs]);
}

/**
 * Inserts a placeholder keyword token at the current cursor position in an input/textarea.
 */
export function insertTokenAtCursor(inputEl, currentValue, token, onChange) {
  const value = String(currentValue || '');
  if (inputEl && typeof inputEl.selectionStart === 'number') {
    const start = inputEl.selectionStart;
    const end = inputEl.selectionEnd ?? start;
    const nextValue = value.slice(0, start) + token + value.slice(end);
    onChange(nextValue);
    requestAnimationFrame(() => {
      inputEl.focus();
      const cursor = start + token.length;
      inputEl.setSelectionRange(cursor, cursor);
    });
    return;
  }

  onChange(`${value}${token}`);
}
