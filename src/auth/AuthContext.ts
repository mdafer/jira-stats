import { createContext, useContext } from 'react';
import type { AuthUser } from '../services/authService';

export interface AuthState {
    user: AuthUser;
    logout: () => Promise<void>;
    /** Replace the signed-in user (e.g. after a password change). */
    setUser: (user: AuthUser) => void;
}

export const AuthContext = createContext<AuthState | null>(null);

/** The signed-in user. Only usable below <AuthGate>, which renders nothing else until signed in. */
export const useAuth = (): AuthState => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used inside <AuthGate>');
    return ctx;
};
