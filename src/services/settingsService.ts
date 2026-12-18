import { api } from './http';

export interface AppSettings {
    /** Working days of the week, 0 = Sunday … 6 = Saturday. */
    workDays: number[];
}

export const settingsApi = {
    /** `defaults` lists settings that were never saved (still the built-in default). */
    /** `holidays`: public holiday dates (YYYY-MM-DD), managed under Time Off → Rules. */
    get: (): Promise<{ settings: AppSettings; defaults: (keyof AppSettings)[]; holidays: string[] }> => api('GET', '/settings'),
    update: (patch: Partial<AppSettings>): Promise<{ settings: AppSettings }> => api('PUT', '/settings', patch),

    getPreference: <T>(key: string): Promise<{ value: T | null }> => api('GET', `/preferences/${encodeURIComponent(key)}`),
    setPreference: <T>(key: string, value: T): Promise<{ value: T }> => api('PUT', `/preferences/${encodeURIComponent(key)}`, { value }),
};
