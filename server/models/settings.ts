import { getAppDb, inTransaction, writeAudit } from './appDb.js';

/**
 * App-wide settings (shared by everyone, changed by admins, logged) and per-user view
 * preferences. Both used to live in each browser's localStorage.
 */

export interface AppSettings {
    /** Working days of the week, 0 = Sunday … 6 = Saturday. */
    workDays: number[];
}

export const DEFAULT_APP_SETTINGS: AppSettings = { workDays: [1, 2, 3, 4, 5] };

const db = () => getAppDb();

const readJson = <T>(sql: string, params: (string | number)[], fallback: T): T => {
    const row = db().prepare(sql).get(...params) as { value: string } | undefined;
    if (!row) return fallback;
    try { return JSON.parse(row.value) as T; } catch { return fallback; }
};

/** Settings plus which keys were never saved (still the built-in default). */
export const getAppSettings = (): { settings: AppSettings; defaults: (keyof AppSettings)[] } => {
    const settings = { ...DEFAULT_APP_SETTINGS };
    const defaults: (keyof AppSettings)[] = [];
    for (const key of Object.keys(DEFAULT_APP_SETTINGS) as (keyof AppSettings)[]) {
        const stored = readJson<AppSettings[typeof key] | null>('SELECT value FROM app_settings WHERE key = ?', [key], null);
        if (stored === null) defaults.push(key);
        else settings[key] = stored;
    }
    return { settings, defaults };
};

export const updateAppSettings = (patch: Partial<AppSettings>, changedBy: string): AppSettings =>
    inTransaction(() => {
        const { settings: current } = getAppSettings();
        const upsert = db().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        for (const key of Object.keys(patch) as (keyof AppSettings)[]) {
            const next = patch[key];
            if (next === undefined) continue;
            const stored = db().prepare('SELECT 1 FROM app_settings WHERE key = ?').get(key);
            if (stored && JSON.stringify(next) === JSON.stringify(current[key])) continue;
            upsert.run(key, JSON.stringify(next));
            writeAudit('setting', 0, 'update', changedBy, { key, value: current[key] }, { key, value: next });
        }
        return getAppSettings().settings;
    });

// ---------- per-user preferences (view state; not audited) ----------

export const getPreference = <T>(userId: number, key: string): T | null =>
    readJson<T | null>('SELECT value FROM user_preferences WHERE user_id = ? AND key = ?', [userId, key], null);

export const setPreference = (userId: number, key: string, value: unknown) => {
    db().prepare(`
        INSERT INTO user_preferences (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(userId, key, JSON.stringify(value), Date.now());
};
