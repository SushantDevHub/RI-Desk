import { useState, useEffect, useCallback } from 'react';
import { getActiveCategories } from '../api/categoryApi.js';
import {
  CATEGORIES,
  isTransactionCategory,
  getCategoryProviderType,
} from '../modules/raise-ticket/fieldConfig.js';

const FALLBACK_CATEGORIES = CATEGORIES.map((name, idx) => ({
  id: idx + 1,
  name,
  isTransaction: isTransactionCategory(name),
  providerType: getCategoryProviderType(name) || '',
  status: 'active',
}));

/**
 * Shared hook providing active Category Master entries synced with /api/categories.
 * Falls back gracefully to static fieldConfig defaults if offline.
 */
export function useMasterCategories() {
  const [categories, setCategories] = useState(FALLBACK_CATEGORIES);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await getActiveCategories();
      if (Array.isArray(list) && list.length > 0) {
        setCategories(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Keep fallback categories cleanly when offline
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
    refresh,
  };
}
