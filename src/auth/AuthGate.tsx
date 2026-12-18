import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authApi, type AuthUser } from '../services/authService';
import { ApiError, SESSION_EXPIRED_EVENT } from '../services/http';
import { AuthContext } from './AuthContext';
import { ForcedPasswordChangeScreen, LoginScreen } from './AuthScreens';

type Status = { kind: 'loading' } | { kind: 'signedOut'; notice: string | null } | { kind: 'signedIn'; user: AuthUser };

/** Shows the sign-in screen until there is a session, then renders the app with the user in context. */
const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [status, setStatus] = useState<Status>({ kind: 'loading' });

    useEffect(() => {
        authApi.me()
            .then(({ user }) => setStatus({ kind: 'signedIn', user }))
            .catch(e => setStatus({ kind: 'signedOut', notice: e instanceof ApiError && e.status === 401 ? null : `Cannot reach the server: ${e.message}` }));
    }, []);

    // Any API call answering 401 (session expired, account disabled, role changed) signs out.
    useEffect(() => {
        const onExpired = () => setStatus(prev =>
            prev.kind === 'signedIn' ? { kind: 'signedOut', notice: 'Your session ended. Please sign in again.' } : prev);
        window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
        return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    }, []);

    const logout = useCallback(async () => {
        try { await authApi.logout(); } catch { /* signing out locally anyway */ }
        setStatus({ kind: 'signedOut', notice: null });
    }, []);

    const setUser = useCallback((user: AuthUser) => setStatus({ kind: 'signedIn', user }), []);

    const ctx = useMemo(() => (status.kind === 'signedIn' ? { user: status.user, logout, setUser } : null), [status, logout, setUser]);

    if (status.kind === 'loading') return null;
    if (status.kind === 'signedOut') return <LoginScreen notice={status.notice} onSignedIn={setUser} />;
    if (status.user.mustChangePassword) return <ForcedPasswordChangeScreen onDone={setUser} onSignOut={logout} />;
    return <AuthContext.Provider value={ctx}>{children}</AuthContext.Provider>;
};

export default AuthGate;
