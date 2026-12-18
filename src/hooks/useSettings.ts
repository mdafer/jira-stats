import { useCallback, useEffect, useState } from 'react';
import { settingsApi, type AppSettings } from '../services/settingsService';

// 0 = Sunday, 1 = Monday, ..., 6 = Saturday
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];

/** Where older versions kept settings in the browser; read once to carry them over, then removed. */
const LEGACY_KEY = 'jira_dashboard_settings';

const readLegacyWorkDays = (): number[] | null => {
    try {
        const days = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null')?.workDays;
        return Array.isArray(days) && days.length > 0 && days.every(d => Number.isInteger(d) && d >= 0 && d <= 6) ? days : null;
    } catch {
        return null;
    }
};

/**
 * Team-wide settings, stored on the server. Everyone reads them; only admins can change them
 * (canEdit). The first time an admin opens the app, a work week they had saved in this browser
 * is carried over if the server still has the default.
 */
export const useSettings = (canEdit: boolean) => {
    const [settings, setSettings] = useState<AppSettings>({ workDays: DEFAULT_WORK_DAYS });
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await settingsApi.get();
                let next = res.settings;
                const legacy = readLegacyWorkDays();
                if (canEdit && legacy && res.defaults.includes('workDays')) {
                    next = (await settingsApi.update({ workDays: legacy })).settings;
                }
                localStorage.removeItem(LEGACY_KEY);
                if (!cancelled) setSettings(next);
            } catch (e) {
                if (!cancelled) setError(e instanceof Error ? e.message : String(e));
            }
        })();
        return () => { cancelled = true; };
    }, [canEdit]);

    const updateWorkDays = useCallback(async (days: number[]) => {
        let previous: AppSettings | null = null;
        setSettings(prev => {
            previous = prev;
            return { ...prev, workDays: days };
        });
        setError(null);
        try {
            setSettings((await settingsApi.update({ workDays: days })).settings);
        } catch (e) {
            if (previous) setSettings(previous);
            setError(e instanceof Error ? e.message : String(e));
        }
    }, []);

    return { settings, updateWorkDays, error };
};
