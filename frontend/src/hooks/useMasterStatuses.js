import { useState, useEffect, useCallback, useMemo } from 'react';
import { getActiveStatuses } from '../api/statusApi.js';

function formatStatusSlugLabel(value = '') {
  const str = String(value || '').trim();
  if (!str) return '';
  return str
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Shared hook providing active Status Master entries dynamically synced with /api/statuses.
 * Displays only records configured by Admin in Masters.
 */
export function useMasterStatuses() {
  const [statuses, setStatuses] = useState([]);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveStatuses();
      if (Array.isArray(list)) {
        setStatuses(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Keep current API-fetched statuses on transient network error
    }
  }, []);

  useEffect(() => {
    refresh();
    function onUpdated() {
      refresh();
    }
    window.addEventListener('statuses-updated', onUpdated);
    return () => window.removeEventListener('statuses-updated', onUpdated);
  }, [refresh]);

  const ticketStatuses = useMemo(
    () => statuses.filter((s) => s.entityType === 'ticket' && s.status !== 'inactive'),
    [statuses]
  );

  const clientStatuses = useMemo(
    () => statuses.filter((s) => s.entityType === 'client' && s.status !== 'inactive'),
    [statuses]
  );

  const employeeStatuses = useMemo(
    () => statuses.filter((s) => s.entityType === 'employee' && s.status !== 'inactive'),
    [statuses]
  );

  const getStatusLabel = useCallback(
    (entityType, value) => {
      const norm = String(value || '').trim().toLowerCase();
      if (!norm) return '';
      const found = statuses.find(
        (s) => s.entityType === entityType && s.value === norm
      );
      return found ? found.label : formatStatusSlugLabel(norm);
    },
    [statuses]
  );

  const getStatusColor = useCallback(
    (entityType, value) => {
      const norm = String(value || '').trim().toLowerCase();
      const found = statuses.find(
        (s) => s.entityType === entityType && s.value === norm
      );
      return found?.color || '#475569';
    },
    [statuses]
  );

  return {
    statuses,
    ticketStatuses,
    clientStatuses,
    employeeStatuses,
    getStatusLabel,
    getStatusColor,
    loadedFromApi,
    refresh,
  };
}
