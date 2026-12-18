import { useCallback, useEffect, useState } from 'react';
import { settingsApi } from '../services/settingsService';

/**
 * A per-user view preference stored on the server (follows the person, not the browser).
 * legacyKey: where an older version kept it in localStorage; carried over once, then removed.
 */
export function usePreference<T>(key: string, initialValue: T, legacyKey?: string): [T, (value: T | ((prev: T) => T)) => void] {
    const [value, setValueState] = useState<T>(initialValue);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                let stored = (await settingsApi.getPreference<T>(key)).value;
                if (legacyKey) {
                    const raw = localStorage.getItem(legacyKey);
                    if (stored === null && raw !== null) {
                        try {
                            stored = (await settingsApi.setPreference<T>(key, JSON.parse(raw) as T)).value;
                        } catch { /* unreadable or rejected legacy value: drop it */ }
                    }
                    localStorage.removeItem(legacyKey);
                }
                if (!cancelled && stored !== null) setValueState(stored);
            } catch { /* keep the default; the view still works */ }
        })();
        return () => { cancelled = true; };
    }, [key, legacyKey]);

    const setValue = useCallback((next: T | ((prev: T) => T)) => {
        setValueState(prev => {
            const resolved = typeof next === 'function' ? (next as (prev: T) => T)(prev) : next;
            settingsApi.setPreference(key, resolved).catch(() => { /* best effort: it's only a view preference */ });
            return resolved;
        });
    }, [key]);

    return [value, setValue];
}
