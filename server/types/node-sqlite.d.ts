declare module 'node:sqlite' {
    /** Values SQLite accepts as parameters and returns in rows. */
    export type SQLValue = null | number | bigint | string | Uint8Array;
    export type SQLRow = Record<string, SQLValue>;

    export class DatabaseSync {
        constructor(path: string, options?: { open?: boolean });
        exec(sql: string): void;
        prepare(sql: string): StatementSync;
        close(): void;
    }

    export interface StatementSync {
        run(...params: SQLValue[]): { changes: number; lastInsertRowid: number | bigint };
        get(...params: SQLValue[]): SQLRow | undefined;
        all(...params: SQLValue[]): SQLRow[];
    }
}
