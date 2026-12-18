import { DatabaseSync } from 'node:sqlite';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'fs';

/**
 * The application database: user accounts, sessions and all time-off / HR data.
 *
 * Kept apart from the Jira cache (data/cache.db) on purpose: the cache can be wiped and
 * rebuilt from Jira at any time, this database cannot. In Docker it lives on its own
 * volume (see docker-compose.yml) and is backed up daily into APP_DATA_DIR/backups.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
// Read when used, not at import: index.ts loads .env after its imports have been evaluated.
export const appDataDir = () =>
    process.env.APP_DATA_DIR ? resolve(process.env.APP_DATA_DIR) : resolve(__dirname, '..', 'app-data');
const backupDir = () => join(appDataDir(), 'backups');
const backupRetentionDays = () => Number(process.env.BACKUP_RETENTION_DAYS) || 30;

let db: DatabaseSync;

export const getAppDb = (): DatabaseSync => db;

export const initAppDatabase = () => {
    mkdirSync(appDataDir(), { recursive: true });
    db = new DatabaseSync(join(appDataDir(), 'app.db'));
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');

    db.exec(`
        -- ---------- accounts ----------
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL,                       -- 'admin' | 'hr' | 'member'
            password_hash TEXT NOT NULL,
            must_change_password INTEGER NOT NULL DEFAULT 1,
            member_id INTEGER,                        -- team_members.id this account belongs to
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            disabled_at INTEGER
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users (username);

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,              -- sha256 of the cookie value; the raw token is never stored
            user_id INTEGER NOT NULL REFERENCES users (id),
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

        -- Failed sign-ins (per account and per IP), kept so a restart doesn't lift a lockout.
        CREATE TABLE IF NOT EXISTS login_failures (
            key TEXT NOT NULL,                        -- 'u:<username>' or 'ip:<address>'
            at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_login_failures ON login_failures (key, at);

        -- ---------- time off ----------
        CREATE TABLE IF NOT EXISTS time_off (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member TEXT NOT NULL,
            year INTEGER NOT NULL,
            type TEXT NOT NULL,
            start_date TEXT,
            end_date TEXT,
            days REAL NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            medical_report INTEGER NOT NULL DEFAULT 0,
            medical_report_ref TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            deleted_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_time_off_year ON time_off (year);

        -- Team members: employment dates drive entitlement and sick-pay tiers.
        CREATE TABLE IF NOT EXISTS team_members (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT,                            -- last working day, if they left
            policy TEXT NOT NULL DEFAULT 'lebanese',  -- 'lebanese' | 'custom'
            tracking_from_year INTEGER,               -- first year balances are tracked here (go-live)
            opening_days REAL NOT NULL DEFAULT 0,     -- days carried into tracking_from_year
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            deleted_at INTEGER
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_name ON team_members (name) WHERE deleted_at IS NULL;

        -- Approved exceptions to the default carry-over: days carried from year into year + 1.
        CREATE TABLE IF NOT EXISTS carryover_overrides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member TEXT NOT NULL,
            year INTEGER NOT NULL,
            days REAL NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            deleted_at INTEGER
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_carryover_member_year ON carryover_overrides (member, year) WHERE deleted_at IS NULL;

        -- A closed year is frozen: its balances are stored and its entries can no longer change.
        CREATE TABLE IF NOT EXISTS year_closures (
            year INTEGER PRIMARY KEY,
            snapshot TEXT NOT NULL,                   -- JSON: per-member balance rows at closing time
            closed_by TEXT NOT NULL,
            closed_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS leave_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        -- ---------- app-wide settings and per-user preferences (instead of browser storage) ----------
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL                       -- JSON
        );

        CREATE TABLE IF NOT EXISTS user_preferences (
            user_id INTEGER NOT NULL REFERENCES users (id),
            key TEXT NOT NULL,
            value TEXT NOT NULL,                      -- JSON
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (user_id, key)
        );

        -- Append-only audit log.
        -- entity: 'entry' | 'member' | 'carryover' | 'setting' | 'closure' | 'user'
        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity TEXT NOT NULL,
            entity_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            changed_by TEXT NOT NULL,
            changed_at INTEGER NOT NULL,
            before_data TEXT,
            after_data TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log (entity, entity_id);
    `);
};

let transactionDepth = 0;

/**
 * Runs fn inside a transaction so a change and its audit row are written together. Nested calls
 * join the outer transaction, so several changes can be saved all-or-nothing.
 */
export const inTransaction = <T>(fn: () => T): T => {
    if (transactionDepth > 0) {
        transactionDepth++;
        try {
            return fn();
        } finally {
            transactionDepth--;
        }
    }
    db.exec('BEGIN');
    transactionDepth = 1;
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (e) {
        db.exec('ROLLBACK');
        throw e;
    } finally {
        transactionDepth = 0;
    }
};

export type AuditAction = 'create' | 'update' | 'delete';

export const writeAudit = (entity: string, entityId: number, action: AuditAction, changedBy: string, before: unknown, after: unknown) => {
    db.prepare(`
        INSERT INTO audit_log (entity, entity_id, action, changed_by, changed_at, before_data, after_data)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(entity, entityId, action, changedBy, Date.now(), before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after));
};

// ---------- backups ----------

const backupName = (d: Date) => `app-${d.toISOString().slice(0, 10)}.db`;

/** Writes today's backup (if not already there) and prunes old ones. Safe to call often. */
export const runBackup = () => {
    try {
        mkdirSync(backupDir(), { recursive: true });
        const target = join(backupDir(), backupName(new Date()));
        if (!existsSync(target)) {
            // VACUUM INTO writes a consistent, compacted copy while the database stays online.
            db.prepare('VACUUM INTO ?').run(target);
            console.log(`[backup] Wrote ${target}`);
        }
        const cutoff = Date.now() - backupRetentionDays() * 86_400_000;
        for (const f of readdirSync(backupDir())) {
            if (!/^app-\d{4}-\d{2}-\d{2}\.db$/.test(f)) continue;
            const p = join(backupDir(), f);
            if (statSync(p).mtimeMs < cutoff) unlinkSync(p);
        }
    } catch (e) {
        console.error('[backup] Failed:', e instanceof Error ? e.message : e);
    }
};

export const scheduleBackups = () => {
    runBackup();
    // Checked hourly; a new file is only written once per calendar day.
    setInterval(runBackup, 60 * 60 * 1000);
};
