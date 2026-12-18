import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TYPE_COLORS, buttonStyle } from './styles';

/**
 * A small "?" that explains a column or field on hover, focus or tap. The tip is positioned
 * against the window (rendered on <body>) so table containers and cards don't clip or offset it.
 */
export const HelpTip: React.FC<{ children: React.ReactNode; label?: string }> = ({ children, label = 'How is this calculated?' }) => {
    const ref = useRef<HTMLButtonElement>(null);
    const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);
    const show = () => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        const width = 280;
        const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
        const above = r.bottom + 160 > window.innerHeight;
        setPos({ left, top: above ? r.top - 6 : r.bottom + 6, above });
    };
    const hide = () => setPos(null);
    return (
        <>
            <button
                ref={ref}
                type="button"
                aria-label={label}
                onMouseEnter={show}
                onMouseLeave={hide}
                onFocus={show}
                onBlur={hide}
                onClick={e => { e.stopPropagation(); if (pos) hide(); else show(); }}
                style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 15, height: 15, marginLeft: '0.3rem', padding: 0, verticalAlign: 'middle',
                    borderRadius: '50%', border: '1px solid var(--text-muted)', background: 'transparent',
                    color: 'var(--text-muted)', fontSize: '0.65rem', fontWeight: 700, lineHeight: 1, cursor: 'help',
                    textTransform: 'none',
                }}
            >
                ?
            </button>
            {pos && createPortal(
                <span
                    role="tooltip"
                    style={{
                        position: 'fixed', left: pos.left, top: pos.top, width: 280, zIndex: 100,
                        transform: pos.above ? 'translateY(-100%)' : undefined,
                        padding: '0.6rem 0.75rem', borderRadius: 8, background: '#0f172a', border: '1px solid var(--border)',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.4)', color: 'var(--text-main, #e2e8f0)',
                        fontSize: '0.78rem', fontWeight: 400, lineHeight: 1.45, textAlign: 'left',
                        textTransform: 'none', letterSpacing: 'normal', whiteSpace: 'normal', pointerEvents: 'none',
                    }}
                >
                    {children}
                </span>,
                // On <body>: a backdrop-filter on the cards would otherwise anchor "fixed" to the card.
                document.body,
            )}
        </>
    );
};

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
