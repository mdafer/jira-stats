import type { Request, Response, NextFunction } from 'express';
import { touchSession, type Role, type User } from '../models/users.js';
import { getAppDb } from '../models/appDb.js';

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: User;
            sessionTokenHash?: string;
        }
    }
}

export const SESSION_COOKIE = 'jd_session';

const readCookie = (req: Request, name: string): string | null => {
    const header = req.headers.cookie;
    if (!header) return null;
    for (const part of header.split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return null;
};

/**
 * COOKIE_SAMESITE: 'strict' (default) sends the session cookie only to pages on this server's
 * site; 'none' is needed when CORS_ORIGINS includes a different site, and requires HTTPS.
 */
const sameSite = (): 'strict' | 'lax' | 'none' => {
    const v = (process.env.COOKIE_SAMESITE || '').toLowerCase();
    return v === 'none' || v === 'lax' ? v : 'strict';
};

/** Secure cookies need HTTPS; set COOKIE_SECURE=true in production, or it follows the request scheme. */
const isSecure = (req: Request) => process.env.COOKIE_SECURE === 'true' || sameSite() === 'none' || req.secure;

export const setSessionCookie = (req: Request, res: Response, token: string) => {
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: sameSite(),
        secure: isSecure(req),
        path: '/',
        // Browser-session cookie; the server enforces idle (8h) and absolute (7d) expiry.
    });
};

export const clearSessionCookie = (req: Request, res: Response) => {
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: sameSite(), secure: isSecure(req), path: '/' });
};

/** Attaches req.user when a valid session cookie is present. Never rejects on its own. */
export const loadSession = (req: Request, _res: Response, next: NextFunction) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) {
        const session = touchSession(token);
        if (session) {
            req.user = session.user;
            req.sessionTokenHash = session.tokenHash;
        }
    }
    next();
};

/** Rejects unauthenticated requests, and accounts that must still change their password. */
export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in' });
    if (req.user.mustChangePassword) return void res.status(403).json({ error: 'You must change your password first', code: 'PASSWORD_CHANGE_REQUIRED' });
    next();
};

export const requireRole = (...roles: Role[]) => (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in' });
    if (!roles.includes(req.user.role)) return void res.status(403).json({ error: 'You do not have permission to do this' });
    next();
};

/** "Jane Doe (jane)" — how the acting user appears in the audit log. */
export const actor = (req: Request) => (req.user ? `${req.user.displayName} (${req.user.username})` : 'unknown');

// ---------- sign-in rate limiting ----------

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 20;
// Stored in the app database so a restart doesn't lift a lockout.

const recentCount = (key: string): number =>
    Number(getAppDb().prepare('SELECT COUNT(*) AS c FROM login_failures WHERE key = ? AND at > ?').get(key, Date.now() - WINDOW_MS)?.c ?? 0);

/** Too many failed sign-ins for this account or from this address in the last 15 minutes? */
export const isLoginBlocked = (ip: string, username: string) =>
    recentCount(`u:${username}`) >= MAX_PER_ACCOUNT || recentCount(`ip:${ip}`) >= MAX_PER_IP;

export const recordLoginFailure = (ip: string, username: string) => {
    const db = getAppDb();
    const now = Date.now();
    const insert = db.prepare('INSERT INTO login_failures (key, at) VALUES (?, ?)');
    insert.run(`u:${username}`, now);
    insert.run(`ip:${ip}`, now);
    db.prepare('DELETE FROM login_failures WHERE at <= ?').run(now - WINDOW_MS);
};

export const clearLoginFailures = (username: string) => {
    getAppDb().prepare('DELETE FROM login_failures WHERE key = ?').run(`u:${username}`);
};
