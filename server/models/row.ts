import type { SQLRow, SQLValue } from 'node:sqlite';

/** Typed readers for SQLite row columns (rows come back as loosely typed values). */
export type Row = SQLRow;

export const num = (v: SQLValue | undefined): number => Number(v ?? 0);
export const numOrNull = (v: SQLValue | undefined): number | null => (v === null || v === undefined ? null : Number(v));
export const str = (v: SQLValue | undefined): string => (v === null || v === undefined ? '' : String(v));
export const strOrNull = (v: SQLValue | undefined): string | null => (v === null || v === undefined ? null : String(v));
export const bool = (v: SQLValue | undefined): boolean => !!Number(v ?? 0);
export const json = <T>(v: SQLValue | undefined, fallback: T): T => {
    if (v === null || v === undefined) return fallback;
    try { return JSON.parse(String(v)) as T; } catch { return fallback; }
};
