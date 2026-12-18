import React from 'react';
import { TYPE_COLORS, buttonStyle } from './styles';

export const Pill: React.FC<{ color: string; children: React.ReactNode; title?: string }> = ({ color, children, title }) => (
    <span
        title={title}
        style={{
            fontSize: '0.75rem',
            padding: '0.15rem 0.6rem',
            borderRadius: '999px',
            background: `${color}22`,
            color,
            border: `1px solid ${color}55`,
            whiteSpace: 'nowrap',
        }}
    >
        {children}
    </span>
);

export const TypeBadge: React.FC<{ type: string }> = ({ type }) => <Pill color={TYPE_COLORS[type] || '#94a3b8'}>{type}</Pill>;

export const EmptyState: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', background: 'rgba(15,23,42,0.4)', borderRadius: '8px' }}>
        {children}
    </div>
);

export const ErrorText: React.FC<{ children: React.ReactNode }> = ({ children }) =>
    children ? <div style={{ fontSize: '0.8rem', color: 'var(--danger)', marginTop: '0.75rem' }}>{children}</div> : null;

/** Bordered box used for inline add/edit forms. */
export const FormBox: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
    <div style={{
        border: '1px solid rgba(99,102,241,0.5)',
        background: 'rgba(99,102,241,0.06)',
        borderRadius: '12px',
        padding: '1.25rem',
        marginBottom: '1.5rem',
    }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h4 style={{ margin: 0 }}>{title}</h4>
            <button type="button" onClick={onClose} style={buttonStyle('ghost')} title="Close">✕</button>
        </div>
        {children}
    </div>
);

/** Inline two-step delete: icon first, then "Delete / Cancel". Avoids browser confirm dialogs. */
export const ConfirmDelete: React.FC<{
    confirming: boolean;
    onAsk: () => void;
    onConfirm: () => void;
    onCancel: () => void;
    icon: React.ReactNode;
}> = ({ confirming, onAsk, onConfirm, onCancel, icon }) =>
    confirming ? (
        <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Delete?</span>
            <button type="button" onClick={onConfirm} style={buttonStyle('danger')}>Delete</button>
            <button type="button" onClick={onCancel} style={buttonStyle('ghost')}>Cancel</button>
        </span>
    ) : (
        <button type="button" onClick={onAsk} style={buttonStyle('ghost')} title="Delete">{icon}</button>
    );
