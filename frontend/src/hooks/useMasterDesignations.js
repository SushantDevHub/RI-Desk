import { useState, useEffect, useCallback } from 'react';
import { getActiveDesignations } from '../api/designationApi.js';

/**
 * Shared hook providing active Designation Master entries dynamically synced with /api/designations.
 * Displays only records configured by Admin in Masters.
 */
export function useMasterDesignations() {
  const [designations, setDesignations] = useState([]);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveDesignations();
      if (Array.isArray(list)) {
        setDesignations(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Keep current API-fetched designations on transient network error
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

  const getDesignationByTitle = useCallback(
    (title = '') => {
      const norm = String(title || '').trim().toLowerCase();
      if (!norm) return null;
      return (
        designations.find(
          (d) =>
            d.status !== 'inactive' &&
            String(d.title || '').trim().toLowerCase() === norm
        ) || null
      );
    },
    [designations]
  );

  const getDesignationCode = useCallback(
    (title = '') => getDesignationByTitle(title)?.code || '',
    [getDesignationByTitle]
  );

  return {
    designations,
    designationTitles: designations
      .filter((d) => d.status !== 'inactive')
      .map((d) => String(d.title || '').trim())
      .filter(Boolean),
    getDesignationByTitle,
    getDesignationCode,
    loadedFromApi,
    refresh,
  };
}
