import { useState, useEffect, useCallback } from 'react';
import { servicesMasterApi, featuresMasterApi } from '../api/catalogMasterApi.js';

export const DEFAULT_SERVICES_LIST = [
  'Broadband',
  'Cable TV',
  'DTH',
  'Electricity',
  'Fastag',
  'Finance',
  'Gift Cards',
  'Insurance',
  'LPG Booking',
  'Landline',
  'Mobile',
  'Payment',
  'Pipe Gas',
  'Postpaid',
  'Recharge',
  'Technical',
  'Wallet',
  'Water',
];

export const DEFAULT_FEATURES_LIST = ['WhatsApp', 'Email'];

function toFallbackRecords(names = []) {
  return names.map((name, idx) => ({
    id: idx + 1,
    name,
    description: '',
    status: 'active',
  }));
}

function useCatalogHook({ apiClient, eventName, fallbackNames }) {
  const [items, setItems] = useState(() => toFallbackRecords(fallbackNames));
  const [loadedFromApi, setLoadedFromApi] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const list = await apiClient.getActive();
      if (Array.isArray(list)) {
        setItems(list);
        setLoadedFromApi(true);
      }
    } catch {
      // Keep default catalog fallback cleanly when offline or unauthenticated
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
 * Shared hook providing active Client Services synced with /api/services.
 */
export function useMasterServices() {
  const { items, names, loadedFromApi, refresh } = useCatalogHook({
    apiClient: servicesMasterApi,
    eventName: 'services-updated',
    fallbackNames: DEFAULT_SERVICES_LIST,
  });

  return {
    services: items,
    serviceNames: names,
    loadedFromApi,
    refresh,
  };
}

/**
 * Shared hook providing active Client Features synced with /api/features.
 */
export function useMasterFeatures() {
  const { items, names, loadedFromApi, refresh } = useCatalogHook({
    apiClient: featuresMasterApi,
    eventName: 'features-updated',
    fallbackNames: DEFAULT_FEATURES_LIST,
  });

  return {
    features: items,
    featureNames: names,
    loadedFromApi,
    refresh,
  };
}
