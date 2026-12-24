import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useConnection } from '../ConnectionContext/connectionContext';
import { API_PATHS } from '../../Config/apiConfig';

export interface SystemFeatures {
  safeguardsEnabled: boolean;
}

// Waits between the first attempt and each retry of the features call on app load.
const FEATURES_RETRY_DELAYS_MS = [1000, 2000, 4000];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const SettingsContext = createContext({
  isTransferFrozen: false,
  setTransferFrozen: (value: boolean) => {},
  // Optional modules this deployment runs, from GET /national/Settings/features (backed by
  // backend env vars, e.g. SAFEGUARDS_ENABLED). Default on until the call answers, and on if
  // every attempt fails, so a registry that predates the endpoint keeps every module it had.
  safeguardsEnabled: true,
  featuresLoaded: false,
  // Re-reads the flags and returns them; on failure returns the last known values. Report
  // submits call it first, so a page that fell back to "on" cannot send safeguards data to a
  // backend that has the module off (and would reject the document for carrying it).
  refreshFeatures: async (): Promise<SystemFeatures> => ({ safeguardsEnabled: true }),
});

export const SettingsContextProvider = ({ children }: React.PropsWithChildren) => {
  const [isTransferFrozen, setIsTransferFrozen] = useState(false);
  const [safeguardsEnabled, setSafeguardsEnabled] = useState(true);
  const [featuresLoaded, setFeaturesLoaded] = useState(false);
  // The last known flags, readable synchronously by refreshFeatures when its call fails.
  const featuresRef = useRef<SystemFeatures>({ safeguardsEnabled: true });
  const { get } = useConnection();

  const setTransferFrozen = (value: boolean) => {
    setIsTransferFrozen(value);
  };

  // One call to the features endpoint. Throws on failure so callers decide whether to retry.
  const fetchFeatures = useCallback(async (): Promise<SystemFeatures> => {
    const response: { data?: { safeguardsEnabled?: boolean } } = await get(
      API_PATHS.SYSTEM_FEATURES
    );
    const features: SystemFeatures = {
      // Only an explicit false turns the module off, matching the backend's default.
      safeguardsEnabled: response?.data?.safeguardsEnabled !== false,
    };
    featuresRef.current = features;
    setSafeguardsEnabled(features.safeguardsEnabled);
    return features;
  }, [get]);

  const refreshFeatures = useCallback(async (): Promise<SystemFeatures> => {
    try {
      return await fetchFeatures();
    } catch (error) {
      console.log('Error refreshing system features, keeping last known values', error);
      return featuresRef.current;
    }
  }, [fetchFeatures]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // A single failed call used to leave the page on the "on" default until a reload. Retry
      // with backoff first; only after every attempt fails does the default stand.
      for (let attempt = 0; attempt <= FEATURES_RETRY_DELAYS_MS.length; attempt++) {
        if (cancelled) return;
        try {
          await fetchFeatures();
          break;
        } catch (error) {
          if (attempt >= FEATURES_RETRY_DELAYS_MS.length) {
            console.log('Error fetching system features, keeping defaults', error);
            break;
          }
          await wait(FEATURES_RETRY_DELAYS_MS[attempt]);
        }
      }
      if (!cancelled) setFeaturesLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // Once per app load: the flags are deployment config and only change on a restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SettingsContext.Provider
      value={{
        isTransferFrozen,
        setTransferFrozen,
        safeguardsEnabled,
        featuresLoaded,
        refreshFeatures,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettingsContext = () => {
  return useContext(SettingsContext);
};
