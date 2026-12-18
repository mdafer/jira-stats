import type { Request, Response } from 'express';
import * as users from '../models/users.js';
import {
    actor,
    clearLoginFailures,
    clearSessionCookie,
    isLoginBlocked,
    recordLoginFailure,
    setSessionCookie,
} from '../middleware/auth.js';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const USERNAME = /^[a-z0-9._@-]{2,64}$/;

/** What the browser is told about the signed-in user. */
const publicUser = (u: users.User) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    memberId: u.memberId,
    memberName: u.memberName,
    mustChangePassword: u.mustChangePassword,
});

const sendError = (res: Response, e: unknown) => {
    if (e instanceof users.UserError) return void res.status(e.status).json({ error: e.message });
    throw e;
};

// ---------- session ----------

export const login = async (req: Request, res: Response) => {
    const username = str(req.body?.username).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = req.ip || 'unknown';
    if (!username || !password) return void res.status(400).json({ error: 'Username and password are required' });
    if (isLoginBlocked(ip, username)) {
        return void res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    }
    const user = await users.verifyCredentials(username, password);
    if (!user) {
        recordLoginFailure(ip, username);
        return void res.status(401).json({ error: 'Wrong username or password' });
    }
    clearLoginFailures(username);
    users.pruneSessions();
    const { token } = users.createSession(user.id);
    setSessionCookie(req, res, token);
    res.json({ user: publicUser(user) });
};

export const logout = (req: Request, res: Response) => {
    if (req.sessionTokenHash) users.deleteSession(req.sessionTokenHash);
    clearSessionCookie(req, res);
    res.json({ success: true });
};

export const me = (req: Request, res: Response) => {
    if (!req.user) return void res.status(401).json({ error: 'Please sign in' });
    res.json({ user: publicUser(req.user) });
};

export const changePassword = async (req: Request, res: Response) => {
    if (!req.user || !req.sessionTokenHash) return void res.status(401).json({ error: 'Please sign in' });
    try {
        await users.changeOwnPassword(req.user.id, String(req.body?.currentPassword ?? ''), String(req.body?.newPassword ?? ''), req.sessionTokenHash);
        res.json({ user: publicUser(users.getUser(req.user.id)!) });
    } catch (e) {
        sendError(res, e);
    }
};

// ---------- user management (admin) ----------

const parseUserInput = (raw: unknown, withUsername: boolean) => {
    const body: Record<string, unknown> = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const username = str(body.username).toLowerCase();
    if (withUsername && !USERNAME.test(username)) {
        throw new users.UserError('Username: 2–64 characters, lowercase letters, digits, and . _ @ - only');
    }
    const displayName = str(body.displayName);
    if (!displayName || displayName.length > 100) throw new users.UserError('Display name is required (max 100 characters)');
    const role = body.role;
    if (typeof role !== 'string' || !(users.ROLES as readonly string[]).includes(role)) throw new users.UserError(`Role must be one of: ${users.ROLES.join(', ')}`);
    const memberId = body.memberId == null || body.memberId === '' ? null : Number(body.memberId);
    if (memberId !== null && (!Number.isInteger(memberId) || memberId <= 0)) throw new users.UserError('Invalid team member');
    return { username, displayName, role: role as users.Role, memberId };
};

export const listUsers = (_req: Request, res: Response) => {
    res.json({ users: users.listUsers().map(u => ({ ...publicUser(u), disabled: u.disabled, createdAt: u.createdAt })) });
};

export const createUser = async (req: Request, res: Response) => {
    try {
        const input = parseUserInput(req.body, true);
        const { user, tempPassword } = await users.createUser(input, actor(req));
        res.status(201).json({ user: publicUser(user), tempPassword });
    } catch (e) {
        sendError(res, e);
    }
};

export const updateUser = (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid id' });
    try {
        const { displayName, role, memberId } = parseUserInput(req.body, false);
        const user = users.updateUser(id, { displayName, role, memberId, disabled: req.body?.disabled === true }, actor(req), req.user!.id);
        res.json({ user: { ...publicUser(user), disabled: user.disabled } });
    } catch (e) {
        sendError(res, e);
    }
};

export const resetPassword = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid id' });
    try {
        const tempPassword = await users.resetPassword(id, actor(req));
        res.json({ tempPassword });
    } catch (e) {
        sendError(res, e);
    }
};
