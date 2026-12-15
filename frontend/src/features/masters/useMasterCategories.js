import { useState, useEffect, useCallback } from 'react';
import { getActiveCategories } from './categoryApi.js';

/**
 * Shared hook providing active Category Master entries dynamically synced with /api/categories.
 * Displays only records configured by Admin in Masters.
 */
export function useMasterCategories() {
  const [categories, setCategories] = useState([]);
  const [loadedFromApi, setLoadedFromApi] = useState(false);
  const [loadError, setLoadError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveCategories();
      setCategories(list);
      setLoadedFromApi(true);
      setLoadError('');
    } catch (error) {
      setLoadError(error.message || 'Failed to load active ticket categories.');
    }
  }, []);

  useEffect(() => {
    refresh();
    function onUpdated() {
      refresh();
    }
    window.addEventListener('categories-updated', onUpdated);
    return () => window.removeEventListener('categories-updated', onUpdated);
  }, [refresh]);

  return {
    categories,
    categoryNames: categories.map((c) => c.name),
    loadedFromApi,
    loadError,
    refresh,
  };
}
