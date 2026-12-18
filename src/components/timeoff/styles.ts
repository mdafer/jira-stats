import type React from 'react';

export const TYPE_COLORS: Record<string, string> = {
    'Annual Leave': '#6366f1',
    Sick: '#ef4444',
    Personal: '#0ea5e9',
    'Public Holiday': '#10b981',
    Other: '#94a3b8',
};

export const inputStyle: React.CSSProperties = {
    background: '#0f172a',
    border: '1px solid var(--border)',
    color: 'white',
    padding: '0.5rem 0.75rem',
    borderRadius: '8px',
    fontSize: '0.85rem',
    colorScheme: 'dark',
    fontFamily: 'inherit',
};

export const labelStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
    fontSize: '0.8rem',
    color: 'var(--text-muted)',
};

export const mutedText: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '0.875rem' };

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const buttonStyle = (variant: ButtonVariant, disabled = false): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: variant === 'ghost' ? '0.3rem 0.5rem' : '0.6rem 1rem',
    borderRadius: '8px',
    fontWeight: 600,
    fontSize: '0.85rem',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    color: variant === 'danger' ? 'var(--danger)' : variant === 'ghost' ? 'var(--text-muted)' : 'white',
    background:
        variant === 'primary' ? 'var(--primary)'
            : variant === 'secondary' ? 'rgba(99,102,241,0.18)'
                : variant === 'danger' ? 'rgba(239,68,68,0.1)'
                    : 'transparent',
    border:
        variant === 'secondary' ? '1px solid rgba(99,102,241,0.5)'
            : variant === 'danger' ? '1px solid rgba(239,68,68,0.4)'
                : '1px solid transparent',
});

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const formatShortDate = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
