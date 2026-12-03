import { useState, useEffect, useCallback } from 'react';
import { getActiveDesignations } from '../api/designationApi.js';

export const FALLBACK_DESIGNATIONS = [
  { id: 1, title: 'Support Specialist', code: 'SSP', department: 'Support', status: 'active' },
  { id: 2, title: 'Technical Support Engineer', code: 'TSE', department: 'Technical Support', status: 'active' },
  { id: 3, title: 'Senior Support Executive', code: 'SSE', department: 'Support', status: 'active' },
  { id: 4, title: 'Helpdesk Analyst', code: 'HDA', department: 'Helpdesk', status: 'active' },
  { id: 5, title: 'Client Relationship Executive', code: 'CRE', department: 'Client Relations', status: 'active' },
  { id: 6, title: 'Operations Executive', code: 'OPE', department: 'Operations', status: 'active' },
  { id: 7, title: 'Billing & Accounts Executive', code: 'BAE', department: 'Billing & Accounts', status: 'active' },
  { id: 8, title: 'System Administrator', code: 'SYS', department: 'IT & Admin', status: 'active' },
  { id: 9, title: 'Team Lead', code: 'TML', department: 'Management', status: 'active' },
];

/**
 * Shared hook providing active Designation Master entries synced with /api/designations.
 * Falls back gracefully to built-in standard job titles when offline.
 */
export function useMasterDesignations() {
  const [designations, setDesignations] = useState(FALLBACK_DESIGNATIONS);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveDesignations();
      if (Array.isArray(list)) {
        setDesignations(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Retain default fallback list smoothly when offline
    }
  }, []);

  useEffect(() => {
    refresh();
    function onUpdated() {
      refresh();
    }
    window.addEventListener('designations-updated', onUpdated);
    return () => window.removeEventListener('designations-updated', onUpdated);
  }, [refresh]);

  return {
    designations,
    designationTitles: designations
      .filter((d) => d.status !== 'inactive')
      .map((d) => String(d.title || '').trim())
      .filter(Boolean),
    loadedFromApi,
    refresh,
  };
}
