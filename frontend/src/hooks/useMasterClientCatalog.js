import { useState, useEffect, useCallback } from 'react';
import { servicesMasterApi, featuresMasterApi } from '../api/catalogMasterApi.js';

function useCatalogHook({ apiClient, eventName }) {
  const [items, setItems] = useState([]);
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await apiClient.getActive();
      if (Array.isArray(list)) {
        setItems(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Keep current API-fetched catalog items on transient network error
    }
  }, [apiClient]);

  useEffect(() => {
    refresh();
    window.addEventListener(eventName, refresh);
    return () => window.removeEventListener(eventName, refresh);
  }, [eventName, refresh]);

  const activeNames = items
    .filter((item) => item.status !== 'inactive')
    .map((item) => String(item.name || '').trim())
    .filter(Boolean);

  return {
    items,
    names: activeNames,
    loadedFromApi,
    refresh,
  };
}

/**
 * Shared hook providing active Client Services dynamically synced with /api/services.
 */
export function useMasterServices() {
  const { items, names, loadedFromApi, refresh } = useCatalogHook({
    apiClient: servicesMasterApi,
    eventName: 'services-updated',
  });

  return {
    services: items,
    serviceNames: names,
    loadedFromApi,
    refresh,
  };
}

/**
 * Shared hook providing active Client Features dynamically synced with /api/features.
 */
export function useMasterFeatures() {
  const { items, names, loadedFromApi, refresh } = useCatalogHook({
    apiClient: featuresMasterApi,
    eventName: 'features-updated',
  });

  return {
    features: items,
    featureNames: names,
    loadedFromApi,
    refresh,
  };
}
