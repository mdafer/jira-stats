import React, { useState } from 'react';
import { KeyRound, LogIn } from 'lucide-react';
import Logo from '../components/Logo';
import { authApi, type AuthUser } from '../services/authService';

const MIN_PASSWORD_LENGTH = 10;

const pageStyle: React.CSSProperties = {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2rem',
};

const cardStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: 380,
    padding: '2rem',
};

const fieldStyle: React.CSSProperties = {
    width: '100%',
    background: '#0f172a',
    border: '1px solid var(--border)',
    color: 'white',
    padding: '0.65rem 0.8rem',
    borderRadius: '8px',
    fontSize: '0.9rem',
    fontFamily: 'inherit',
};

const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-muted)' };

const submitStyle = (disabled: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    width: '100%',
    padding: '0.7rem 1rem',
    borderRadius: '8px',
    border: 'none',
    background: 'var(--primary)',
    color: 'white',
    fontWeight: 600,
    fontSize: '0.9rem',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.6 : 1,
});

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

const Brand: React.FC = () => (
    <h2 style={{ fontSize: '1.5rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Logo /> {import.meta.env.VITE_PROJECT_TITLE || 'JiraStats'}
    </h2>
);

export const LoginScreen: React.FC<{ onSignedIn: (user: AuthUser) => void; notice?: string | null }> = ({ onSignedIn, notice }) => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const { user } = await authApi.login(username.trim(), password);
            onSignedIn(user);
        } catch (err) {
            setError(errorMessage(err));
            setPassword('');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div style={pageStyle}>
            <form onSubmit={submit} className="glass-morphism" style={cardStyle}>
                <Brand />
                <h3 style={{ marginBottom: '0.25rem' }}>Sign in</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.5rem' }}>
                    Accounts are created by an admin. Ask them if you don't have one.
                </p>
                {notice && <div style={{ fontSize: '0.85rem', color: 'var(--warning)', marginBottom: '1rem' }}>{notice}</div>}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <label style={labelStyle}>
                        Username
                        <input value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoFocus required style={fieldStyle} />
                    </label>
                    <label style={labelStyle}>
                        Password
                        <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required style={fieldStyle} />
                    </label>
                    {error && <div style={{ fontSize: '0.85rem', color: 'var(--danger)' }}>{error}</div>}
                    <button type="submit" disabled={busy} style={submitStyle(busy)}>
                        <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign in'}
                    </button>
                </div>
            </form>
        </div>
    );
};

/** Change-password form; used full-screen when a change is required, and from the sidebar. */
export const ChangePasswordForm: React.FC<{
    forced: boolean;
    onDone: (user: AuthUser) => void;
    onCancel?: () => void;
}> = ({ forced, onDone, onCancel }) => {
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (next.length < MIN_PASSWORD_LENGTH) return setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
        if (next !== confirm) return setError('The two new passwords do not match.');
        setBusy(true);
        setError(null);
        try {
            const { user } = await authApi.changePassword(current, next);
            onDone(user);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
                <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <KeyRound size={18} color="#6366f1" /> {forced ? 'Choose a new password' : 'Change password'}
                </h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    {forced
                        ? 'You signed in with a temporary password. Choose your own to continue.'
                        : 'Your other signed-in sessions will be signed out.'}
                    {' '}At least {MIN_PASSWORD_LENGTH} characters.
                </p>
            </div>
            <label style={labelStyle}>
                {forced ? 'Temporary password' : 'Current password'}
                <input type="password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" required autoFocus style={fieldStyle} />
            </label>
            <label style={labelStyle}>
                New password
                <input type="password" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" required style={fieldStyle} />
            </label>
            <label style={labelStyle}>
                Repeat new password
                <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" required style={fieldStyle} />
            </label>
            {error && <div style={{ fontSize: '0.85rem', color: 'var(--danger)' }}>{error}</div>}
            <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="submit" disabled={busy} style={submitStyle(busy)}>{busy ? 'Saving…' : 'Save new password'}</button>
                {onCancel && (
                    <button type="button" onClick={onCancel} style={{ ...submitStyle(false), background: 'transparent', border: '1px solid var(--border)', width: 'auto' }}>
                        Cancel
                    </button>
                )}
            </div>
        </form>
    );
};

export const ForcedPasswordChangeScreen: React.FC<{ onDone: (user: AuthUser) => void; onSignOut: () => void }> = ({ onDone, onSignOut }) => (
    <div style={pageStyle}>
        <div className="glass-morphism" style={cardStyle}>
            <Brand />
            <ChangePasswordForm forced onDone={onDone} />
            <button type="button" onClick={onSignOut} style={{ marginTop: '1rem', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem' }}>
                Sign out
            </button>
        </div>
    </div>
);
