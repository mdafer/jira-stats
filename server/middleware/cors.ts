import type { Request, Response, NextFunction, RequestHandler } from 'express';
import cors from 'cors';

/**
 * Cross-origin access. By default the API only serves pages from the same server (nginx in
 * Docker, the Vite proxy in development). CORS_ORIGINS lists other origins allowed to call it
 * with the user's session, e.g. "https://intranet.example.com,https://other.example.com".
 */
export const allowedOrigins = (): string[] =>
    (process.env.CORS_ORIGINS || '')
        .split(',')
        .map(o => o.trim().replace(/\/+$/, ''))
        .filter(Boolean);

export const crossOrigin = (): RequestHandler => {
    const origins = allowedOrigins();
    if (origins.length === 0) return (_req, _res, next) => next();
    console.log(`[cors] Allowing cross-origin requests from: ${origins.join(', ')}`);
    return cors({ origin: origins, credentials: true, maxAge: 600 });
};

/** Header the app sends on every request; see requireAppHeader. */
export const APP_HEADER = 'x-requested-with';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Anti-forgery check for requests that change something. Another site can make a browser send
 * a plain form post (with cookies, if they are SameSite=None), but it cannot add a custom
 * header unless CORS_ORIGINS allows that site.
 */
export const requireAppHeader = (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method) || req.get(APP_HEADER)) return next();
    res.status(403).json({ error: 'Missing request header' });
};
