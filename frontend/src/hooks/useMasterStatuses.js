import { useState, useEffect, useCallback, useMemo } from 'react';
import { getActiveStatuses } from '../api/statusApi.js';

const FALLBACK_STATUSES = [
  { id: 1, entityType: 'ticket', label: 'Open', value: 'open', color: '#2563eb', status: 'active' },
  { id: 2, entityType: 'ticket', label: 'In Progress', value: 'in-progress', color: '#d97706', status: 'active' },
  { id: 3, entityType: 'ticket', label: 'Resolved', value: 'resolved', color: '#059669', status: 'active' },
  { id: 4, entityType: 'client', label: 'Active', value: 'active', color: '#059669', status: 'active' },
  { id: 5, entityType: 'client', label: 'Inactive', value: 'inactive', color: '#64748b', status: 'active' },
  { id: 6, entityType: 'client', label: 'Suspended', value: 'suspended', color: '#d97706', status: 'active' },
  { id: 7, entityType: 'client', label: 'Terminated', value: 'terminated', color: '#dc2626', status: 'active' },
  { id: 8, entityType: 'employee', label: 'Active', value: 'active', color: '#059669', status: 'active' },
  { id: 9, entityType: 'employee', label: 'Inactive', value: 'inactive', color: '#64748b', status: 'active' },
];

function formatFallbackLabel(value = '') {
  const str = String(value || '').trim();
  if (!str) return '';
  return str
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Shared hook providing active Status Master entries synced with /api/statuses.
 * Falls back gracefully to built-in Ticket, Client, and Employee statuses if offline.
 */
export function useMasterStatuses() {
  const [statuses, setStatuses] = useState(FALLBACK_STATUSES);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveStatuses();
      if (Array.isArray(list) && list.length > 0) {
        setStatuses(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Retain defaults smoothly if offline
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
      const found =
        statuses.find((s) => s.entityType === entityType && s.value === norm) ||
        FALLBACK_STATUSES.find((s) => s.entityType === entityType && s.value === norm);
      return found ? found.label : formatFallbackLabel(norm);
    },
    [statuses]
  );

  const getStatusColor = useCallback(
    (entityType, value) => {
      const norm = String(value || '').trim().toLowerCase();
      const found =
        statuses.find((s) => s.entityType === entityType && s.value === norm) ||
        FALLBACK_STATUSES.find((s) => s.entityType === entityType && s.value === norm);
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
