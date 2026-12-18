import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Plus, Pencil, KeyRound, Copy, Check } from 'lucide-react';
import { authApi, type ManagedUser } from '../services/authService';
import { timeOffApi, type TeamMember } from '../services/timeOffService';
import { PERMISSION_MATRIX, ROLES, ROLE_LABELS, ROLE_SUMMARIES, type Role } from '../constants/permissions';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorText, FormBox, Pill } from './timeoff/ui';
import { buttonStyle, errorMessage, inputStyle, labelStyle, mutedText } from './timeoff/styles';

const ROLE_COLORS: Record<Role, string> = { admin: '#ef4444', hr: '#0ea5e9', member: '#10b981' };

interface FormState {
    id: number | null;
    username: string;
    displayName: string;
    role: Role;
    memberId: number | null;
    disabled: boolean;
}

/**
 * Copies text. The Clipboard API only exists on HTTPS pages and localhost, so on a plain
 * http:// address fall back to copying from a temporary, selected text field.
 */
async function copyText(text: string): Promise<boolean> {
    if (window.isSecureContext && navigator.clipboard) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch { /* fall through to the fallback */ }
    }
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.position = 'fixed';
    field.style.top = '-1000px';
    document.body.appendChild(field);
    field.select();
    try {
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        field.remove();
    }
}

/** Shows a one-time password once, with a copy button. */
const OneTimePassword: React.FC<{ username: string; password: string; onClose: () => void }> = ({ username, password, onClose }) => {
    const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
    useEffect(() => {
        if (status !== 'copied') return;
        const t = setTimeout(() => setStatus('idle'), 2000);
        return () => clearTimeout(t);
    }, [status]);
    const copy = async () => setStatus((await copyText(password)) ? 'copied' : 'failed');
    const copied = status === 'copied';
    return (
        <div style={{ border: '1px solid rgba(16,185,129,0.5)', background: 'rgba(16,185,129,0.08)', borderRadius: '12px', padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
            <div style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}>
                One-time password for <strong>{username}</strong>. Share it privately — it is shown only once and must be changed at first sign-in.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <code style={{ fontSize: '1.05rem', background: '#0f172a', padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border)', userSelect: 'all' }}>{password}</code>
                <button type="button" onClick={copy} style={buttonStyle('secondary')}>
                    {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
                </button>
                <button type="button" onClick={onClose} style={buttonStyle('ghost')}>Done</button>
            </div>
            {status === 'failed' && <ErrorText>Couldn't copy automatically. Select the password and copy it by hand.</ErrorText>}
        </div>
    );
};

const fetchUsersAndMembers = () => Promise.all([authApi.listUsers(), timeOffApi.load()]);

const UsersView: React.FC = () => {
    const { user: me } = useAuth();
    const [users, setUsers] = useState<ManagedUser[]>([]);
    const [members, setMembers] = useState<TeamMember[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [form, setForm] = useState<FormState | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [oneTime, setOneTime] = useState<{ username: string; password: string } | null>(null);
    const [confirmResetId, setConfirmResetId] = useState<number | null>(null);

    const apply = useCallback(([u, t]: Awaited<ReturnType<typeof fetchUsersAndMembers>>) => {
        setUsers(u.users);
        setMembers(t.members);
        setError(null);
    }, []);

    const load = useCallback(async () => {
        try {
            apply(await fetchUsersAndMembers());
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setLoading(false);
        }
    }, [apply]);

    // First load; ignore a response that arrives after leaving the page.
    useEffect(() => {
        let active = true;
        fetchUsersAndMembers()
            .then(r => { if (active) apply(r); }, e => { if (active) setError(errorMessage(e)); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [apply]);

    const memberName = (id: number | null) => members.find(m => m.id === id)?.name;

    const save = async () => {
        if (!form) return;
        setSaving(true);
        setFormError(null);
        try {
            const input = { displayName: form.displayName.trim(), role: form.role, memberId: form.memberId };
            if (form.id === null) {
                const { user, tempPassword } = await authApi.createUser({ ...input, username: form.username.trim().toLowerCase() });
                setOneTime({ username: user.username, password: tempPassword });
            } else {
                await authApi.updateUser(form.id, { ...input, disabled: form.disabled });
            }
            setForm(null);
            await load();
        } catch (e) {
            setFormError(errorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const resetPassword = async (u: ManagedUser) => {
        setConfirmResetId(null);
        try {
            const { tempPassword } = await authApi.resetPassword(u.id);
            setOneTime({ username: u.username, password: tempPassword });
        } catch (e) {
            setError(errorMessage(e));
        }
    };

    const linkableMembers = (current: number | null) =>
        members.filter(m => m.id === current || !users.some(u => u.memberId === m.id));

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="card glass-morphism">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                    <ShieldCheck color="#6366f1" />
                    <h3 style={{ margin: 0 }}>Users</h3>
                    <button
                        type="button"
                        onClick={() => { setForm({ id: null, username: '', displayName: '', role: 'member', memberId: null, disabled: false }); setFormError(null); }}
                        style={{ ...buttonStyle('primary'), marginLeft: 'auto' }}
                    >
                        <Plus size={16} /> Add user
                    </button>
                </div>
                <p style={{ ...mutedText, marginBottom: '1.5rem' }}>
                    New accounts get a one-time password that must be changed at first sign-in. Link a member account to its team member so they can see their own time off.
                    Every account change is recorded in the change log.
                </p>

                {oneTime && <OneTimePassword {...oneTime} onClose={() => setOneTime(null)} />}
                <ErrorText>{error}</ErrorText>

                {form && (
                    <FormBox title={form.id === null ? 'Add user' : `Edit ${form.username}`} onClose={() => setForm(null)}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end' }}>
                            {form.id === null && (
                                <label style={labelStyle}>
                                    Username
                                    <input value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} placeholder="e.g. jane.doe" style={inputStyle} autoFocus />
                                </label>
                            )}
                            <label style={{ ...labelStyle, minWidth: 200 }}>
                                Display name
                                <input value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} placeholder="Jane Doe" style={inputStyle} />
                            </label>
                            <label style={labelStyle}>
                                Role
                                <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as Role })} style={inputStyle}>
                                    {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                                </select>
                            </label>
                            <label style={{ ...labelStyle, minWidth: 200 }}>
                                Team member (their own time off)
                                <select
                                    value={form.memberId ?? ''}
                                    onChange={e => setForm({ ...form, memberId: e.target.value ? Number(e.target.value) : null })}
                                    style={inputStyle}
                                >
                                    <option value="">— not linked —</option>
                                    {linkableMembers(form.memberId).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                                </select>
                            </label>
                            {form.id !== null && form.id !== me.id && (
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', paddingBottom: '0.5rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={form.disabled} onChange={e => setForm({ ...form, disabled: e.target.checked })} style={{ accentColor: 'var(--danger)' }} />
                                    Disabled (cannot sign in)
                                </label>
                            )}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>{ROLE_SUMMARIES[form.role]}</div>
                        {form.role === 'member' && form.memberId === null && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.5rem' }}>
                                Not linked to a team member: they will not see any time off. Add the person under Time Off → Members first if they are not listed.
                            </div>
                        )}
                        <ErrorText>{formError}</ErrorText>
                        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
                            <button type="button" onClick={save} disabled={saving} style={buttonStyle('primary', saving)}>
                                {saving ? 'Saving…' : form.id === null ? 'Create account' : 'Save changes'}
                            </button>
                            <button type="button" onClick={() => setForm(null)} style={buttonStyle('ghost')}>Cancel</button>
                        </div>
                    </FormBox>
                )}

                {loading ? (
                    <EmptyState>Loading…</EmptyState>
                ) : (
                    <div className="table-container" style={{ marginTop: 0 }}>
                        <table>
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Username</th>
                                    <th>Role</th>
                                    <th>Team member</th>
                                    <th>Status</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.map(u => (
                                    <tr key={u.id} style={{ opacity: u.disabled ? 0.55 : 1 }}>
                                        <td style={{ fontWeight: 600 }}>{u.displayName}{u.id === me.id && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> (you)</span>}</td>
                                        <td>{u.username}</td>
                                        <td><Pill color={ROLE_COLORS[u.role]}>{ROLE_LABELS[u.role]}</Pill></td>
                                        <td style={{ color: u.memberId ? undefined : 'var(--text-muted)' }}>{memberName(u.memberId) || '—'}</td>
                                        <td>
                                            {u.disabled ? <Pill color="#94a3b8">Disabled</Pill>
                                                : u.mustChangePassword ? <Pill color="#f59e0b">Awaiting first sign-in</Pill>
                                                    : <Pill color="#10b981">Active</Pill>}
                                        </td>
                                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                            {confirmResetId === u.id ? (
                                                <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
                                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Reset password and sign them out?</span>
                                                    <button type="button" onClick={() => resetPassword(u)} style={buttonStyle('danger')}>Reset</button>
                                                    <button type="button" onClick={() => setConfirmResetId(null)} style={buttonStyle('ghost')}>Cancel</button>
                                                </span>
                                            ) : (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setForm({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, memberId: u.memberId, disabled: u.disabled }); setFormError(null); }}
                                                        style={buttonStyle('ghost')}
                                                        title="Edit"
                                                    >
                                                        <Pencil size={15} />
                                                    </button>
                                                    {u.id !== me.id && (
                                                        <button type="button" onClick={() => setConfirmResetId(u.id)} style={buttonStyle('ghost')} title="Reset password">
                                                            <KeyRound size={15} />
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <div className="card glass-morphism">
                <h3 style={{ marginBottom: '0.75rem' }}>Roles & permissions</h3>
                <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
                    {ROLES.map(r => (
                        <div key={r} style={{ flex: '1 1 220px', border: '1px solid var(--border)', borderRadius: '10px', padding: '0.85rem 1rem', background: 'rgba(15,23,42,0.35)' }}>
                            <Pill color={ROLE_COLORS[r]}>{ROLE_LABELS[r]}</Pill>
                            <div style={{ ...mutedText, fontSize: '0.8rem', marginTop: '0.5rem' }}>{ROLE_SUMMARIES[r]}</div>
                        </div>
                    ))}
                </div>
                <div className="table-container" style={{ marginTop: 0 }}>
                    <table>
                        <thead>
                            <tr>
                                <th>Area</th>
                                {ROLES.map(r => <th key={r}>{ROLE_LABELS[r]}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {PERMISSION_MATRIX.map(row => (
                                <tr key={row.area}>
                                    <td>{row.area}</td>
                                    {ROLES.map(r => (
                                        <td key={r} style={{ color: row[r] === '—' ? 'var(--text-muted)' : undefined, fontSize: '0.8rem' }}>{row[r]}</td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p style={{ ...mutedText, fontSize: '0.8rem', marginTop: '0.75rem' }}>
                    Enforced by the server, not just hidden in the interface. There is always at least one active admin; admins cannot disable themselves.
                    Changing someone's role or disabling them signs them out immediately.
                </p>
            </div>
        </div>
    );
};

export default UsersView;
