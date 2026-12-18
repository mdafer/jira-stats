export const API_URL = import.meta.env.VITE_API_URL || '/api';

/** Fired when the server says the session is gone, so the app can show the sign-in screen. */
export const SESSION_EXPIRED_EVENT = 'auth:session-expired';

export class ApiError extends Error {
    readonly status: number;
    readonly code?: string;
    constructor(message: string, status: number, code?: string) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

export const handleResponse = async (res: Response) => {
    if (!res.ok) {
        let message = `HTTP ${res.status}`;
        let code: string | undefined;
        try {
            const body = await res.json();
            if (body?.error) message = body.error;
            code = body?.code;
        } catch { /* non-JSON error body */ }
        if (res.status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        throw new ApiError(message, res.status, code);
    }
    return res.json();
};

/**
 * JSON request to the API with the session cookie. 'include' so it also works when VITE_API_URL
 * points at another origin (allowed by the server's CORS_ORIGINS). The X-Requested-With header is
 * the server's anti-forgery check for requests that change data.
 */
export const api = (method: string, path: string, body?: unknown) =>
    fetch(`${API_URL}${path}`, {
        method,
        credentials: 'include',
        headers: {
            'X-Requested-With': 'jira-dashboard',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    }).then(handleResponse);
