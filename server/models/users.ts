import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { bool, num, numOrNull, str, strOrNull, type Row } from './row.js';
import { promisify } from 'node:util';
import { getAppDb, inTransaction, writeAudit } from './appDb.js';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }) => Promise<Buffer>;

export const ROLES = ['admin', 'hr', 'member'] as const;
export type Role = typeof ROLES[number];

export interface User {
    id: number;
    username: string;
    displayName: string;
    role: Role;
    mustChangePassword: boolean;
    memberId: number | null;
    /** Name of the linked team member (resolved), used to scope a member's own time-off data. */
    memberName: string | null;
    createdAt: number;
    updatedAt: number;
    disabled: boolean;
}

export const MIN_PASSWORD_LENGTH = 10;
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;      // signed out after 8 hours without activity
const SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000;  // and after 7 days regardless

export class UserError extends Error {
    constructor(message: string, public status = 400) { super(message); }
}

const db = () => getAppDb();

// ---------- passwords ----------

const SCRYPT = { N: 16384, r: 8, p: 1 };

export const hashPassword = async (password: string): Promise<string> => {
    const salt = randomBytes(16);
    const key = await scrypt(password, salt, 64, SCRYPT);
    return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
};

const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
    const [scheme, n, r, p, saltB64, keyB64] = stored.split('$');
    if (scheme !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64');
    const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
    return key.length === expected.length && timingSafeEqual(key, expected);
};

// A fixed hash so a login for an unknown user costs the same time as a real one.
let dummyHash: string | null = null;

/** Readable random password: no look-alike characters. */
export const generatePassword = (length = 16): string => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = randomBytes(length);
    return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
};

export const checkPasswordStrength = (password: string): string | null => {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
    }
    if (password.length > 200) return 'Password is too long';
    return null;
};

// ---------- users ----------

const rowToUser = (row: Row): User => ({
    id: num(row.id),
    username: str(row.username),
    displayName: str(row.display_name),
    role: str(row.role) as Role,
    mustChangePassword: bool(row.must_change_password),
    memberId: numOrNull(row.member_id),
    memberName: strOrNull(row.member_name),
    createdAt: num(row.created_at),
    updatedAt: num(row.updated_at),
    disabled: row.disabled_at != null,
});

const USER_SELECT = `
    SELECT u.*, m.name AS member_name
    FROM users u
    LEFT JOIN team_members m ON m.id = u.member_id AND m.deleted_at IS NULL
`;

export const getUser = (id: number): User | null => {
    const row = db().prepare(`${USER_SELECT} WHERE u.id = ?`).get(id);
    return row ? rowToUser(row) : null;
};

export const listUsers = (): User[] => db().prepare(`${USER_SELECT} ORDER BY u.disabled_at IS NOT NULL, u.display_name`).all().map(rowToUser);

/** Audit-safe view of a user (never includes the password hash). */
const auditView = (u: User) => ({ username: u.username, displayName: u.displayName, role: u.role, memberId: u.memberId, memberName: u.memberName, disabled: u.disabled });

const activeAdminCount = (): number =>
    (db().prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled_at IS NULL").get() as { c: number }).c;

const checkMemberLink = (memberId: number | null) => {
    if (memberId === null) return;
    const exists = db().prepare('SELECT 1 FROM team_members WHERE id = ? AND deleted_at IS NULL').get(memberId);
    if (!exists) throw new UserError('Linked team member not found');
};

export interface UserInput {
    username: string;
    displayName: string;
    role: Role;
    memberId: number | null;
}

/** Creates an account with a one-time password the user must change at first sign-in. */
export const createUser = async (input: UserInput, changedBy: string): Promise<{ user: User; tempPassword: string }> => {
    const tempPassword = generatePassword();
    const hash = await hashPassword(tempPassword);
    const user = inTransaction(() => {
        if (db().prepare('SELECT 1 FROM users WHERE username = ?').get(input.username)) {
            throw new UserError(`Username "${input.username}" is already taken`, 409);
        }
        checkMemberLink(input.memberId);
        const now = Date.now();
        const result = db().prepare(`
            INSERT INTO users (username, display_name, role, password_hash, must_change_password, member_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, 1, ?, ?, ?)
        `).run(input.username, input.displayName, input.role, hash, input.memberId, now, now);
        const created = getUser(Number(result.lastInsertRowid))!;
        writeAudit('user', created.id, 'create', changedBy, null, auditView(created));
        return created;
    });
    return { user, tempPassword };
};

export const updateUser = (id: number, input: Omit<UserInput, 'username'> & { disabled: boolean }, changedBy: string, actingUserId: number): User =>
    inTransaction(() => {
        const before = getUser(id);
        if (!before) throw new UserError('User not found', 404);
        checkMemberLink(input.memberId);
        const losingAdmin = before.role === 'admin' && !before.disabled && (input.role !== 'admin' || input.disabled);
        if (losingAdmin && activeAdminCount() <= 1) throw new UserError('There must always be at least one active admin');
        if (id === actingUserId && input.disabled) throw new UserError('You cannot disable your own account');

        const now = Date.now();
        db().prepare(`
            UPDATE users
            SET display_name = ?, role = ?, member_id = ?,
                disabled_at = CASE WHEN ? THEN COALESCE(disabled_at, ?) ELSE NULL END,
                updated_at = ?
            WHERE id = ?
        `).run(input.displayName, input.role, input.memberId, input.disabled ? 1 : 0, now, now, id);
        // Role or access changes take effect immediately: end the account's other sessions.
        if (input.disabled || input.role !== before.role) {
            db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
        }
        const after = getUser(id)!;
        writeAudit('user', id, 'update', changedBy, auditView(before), auditView(after));
        return after;
    });

/** Admin reset: new one-time password, all of the user's sessions end. */
export const resetPassword = async (id: number, changedBy: string): Promise<string> => {
    const user = getUser(id);
    if (!user) throw new UserError('User not found', 404);
    const tempPassword = generatePassword();
    const hash = await hashPassword(tempPassword);
    inTransaction(() => {
        db().prepare('UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?').run(hash, Date.now(), id);
        db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
        writeAudit('user', id, 'update', changedBy, null, { username: user.username, event: 'password reset — one-time password issued' });
    });
    return tempPassword;
};

/** User changes their own password; other sessions of theirs end. */
export const changeOwnPassword = async (id: number, currentPassword: string, newPassword: string, keepTokenHash: string) => {
    const row = db().prepare('SELECT password_hash FROM users WHERE id = ? AND disabled_at IS NULL').get(id) as { password_hash: string } | undefined;
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) throw new UserError('Current password is incorrect', 403);
    const strength = checkPasswordStrength(newPassword);
    if (strength) throw new UserError(strength);
    if (currentPassword === newPassword) throw new UserError('Choose a password different from the current one');
    const hash = await hashPassword(newPassword);
    const user = getUser(id)!;
    inTransaction(() => {
        db().prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(hash, Date.now(), id);
        db().prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(id, keepTokenHash);
        writeAudit('user', id, 'update', `${user.displayName} (${user.username})`, null, { username: user.username, event: 'password changed' });
    });
};

// ---------- sessions ----------

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Returns the user on valid credentials, else null. Disabled accounts cannot sign in. */
export const verifyCredentials = async (username: string, password: string): Promise<User | null> => {
    const row = db().prepare('SELECT id, password_hash, disabled_at FROM users WHERE username = ?').get(username) as
        { id: number; password_hash: string; disabled_at: number | null } | undefined;
    if (!row) {
        dummyHash ??= await hashPassword(generatePassword());
        await verifyPassword(password, dummyHash);
        return null;
    }
    const ok = await verifyPassword(password, row.password_hash);
    if (!ok || row.disabled_at != null) return null;
    return getUser(row.id);
};

export const createSession = (userId: number): { token: string; expiresAt: number } => {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = now + SESSION_IDLE_MS;
    db().prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hashToken(token), userId, now, expiresAt);
    return { token, expiresAt };
};

/** Looks up a session, slides its idle expiry, and returns the (active) user. */
export const touchSession = (token: string): { user: User; tokenHash: string } | null => {
    const tokenHash = hashToken(token);
    const row = db().prepare('SELECT user_id, created_at, expires_at FROM sessions WHERE token_hash = ?').get(tokenHash) as
        { user_id: number; created_at: number; expires_at: number } | undefined;
    const now = Date.now();
    if (!row) return null;
    if (row.expires_at < now || row.created_at + SESSION_MAX_MS < now) {
        db().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
        return null;
    }
    const user = getUser(row.user_id);
    if (!user || user.disabled) return null;
    const newExpiry = Math.min(now + SESSION_IDLE_MS, row.created_at + SESSION_MAX_MS);
    // Avoid a write on every request: only extend when a minute has passed.
    if (newExpiry - row.expires_at > 60_000) {
        db().prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(newExpiry, tokenHash);
    }
    return { user, tokenHash };
};

export const deleteSession = (tokenHash: string) => {
    db().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
};

export const pruneSessions = () => {
    db().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
};

// ---------- first admin ----------

/**
 * Creates the main admin account the first time the server starts with no admin, using
 * exactly ADMIN_USERNAME / ADMIN_PASSWORD from the environment (no generated password).
 * It must be changed at first sign-in, where the normal password rules apply.
 */
export const ensureAdminAccount = async () => {
    const anyAdmin = db().prepare("SELECT 1 FROM users WHERE role = 'admin'").get();
    if (anyAdmin) return;

    const username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!password) {
        console.error('============================================================');
        console.error('[auth] No admin account exists and ADMIN_PASSWORD is not set.');
        console.error('[auth] Set ADMIN_PASSWORD in .env and restart to create it. Nobody can sign in until then.');
        console.error('============================================================');
        return;
    }
    if (checkPasswordStrength(password)) {
        console.warn(`[auth] ADMIN_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters. Using it anyway; it must be changed at first sign-in.`);
    }
    const hash = await hashPassword(password);
    const now = Date.now();
    inTransaction(() => {
        const result = db().prepare(`
            INSERT INTO users (username, display_name, role, password_hash, must_change_password, created_at, updated_at)
            VALUES (?, 'Administrator', 'admin', ?, 1, ?, ?)
        `).run(username, hash, now, now);
        writeAudit('user', Number(result.lastInsertRowid), 'create', 'system', null, { username, displayName: 'Administrator', role: 'admin' });
    });
    console.log(`[auth] Created the admin account "${username}" with the ADMIN_PASSWORD from the environment. It must be changed at first sign-in.`);
};
