import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, UserPlus } from 'lucide-react';
import { timeOffApi, type Policy, type TeamMember } from '../../services/timeOffService';
import { POLICY_LABELS, firstTrackedYear, formatService } from '../../utils/leavePolicy';
import { formatDays, parseIsoLocal } from '../../utils/timeOffUtils';
import type { TimeOffCtx } from './context';
import { ConfirmDelete, EmptyState, ErrorText, FormBox, HelpTip, Pill } from './ui';
import { buttonStyle, errorMessage, formatShortDate, inputStyle, labelStyle, mutedText } from './styles';

interface MemberForm {
    id: number | null;
    name: string;
    startDate: string;
    endDate: string;
    policy: Policy;
    /** Blank = track from the start date. */
    trackingFromYear: string;
    openingDays: string;
}

const toForm = (m: TeamMember): MemberForm => ({
    id: m.id,
    name: m.name,
    startDate: m.startDate,
    endDate: m.endDate || '',
    policy: m.policy,
    trackingFromYear: m.trackingFromYear === null ? '' : String(m.trackingFromYear),
    openingDays: m.trackingFromYear === null ? '' : String(m.openingDays),
});

const MembersPanel: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data } = ctx;
    const [form, setForm] = useState<MemberForm | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    // People with time off but no profile — they need a start date before balances can be computed.
    const withoutProfile = useMemo(() => {
        const names = new Set(data.entries.map(e => e.member).filter(n => !ctx.membersByName.has(n)));
        return Array.from(names).sort();
    }, [data.entries, ctx.membersByName]);

    // People in Jira who aren't members yet (names compared ignoring case), split by recent activity.
    const [showInactive, setShowInactive] = useState(false);
    const fromJira = useMemo(() => {
        const known = new Set([...data.members.map(m => m.name), ...withoutProfile].map(n => n.toLowerCase()));
        const toAdd = (data.jiraPeople || []).filter(p => !known.has(p.name.toLowerCase()));
        const cutoff = new Date();
        cutoff.setFullYear(cutoff.getFullYear() - 1);
        const since = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
        return {
            active: toAdd.filter(p => p.lastActive && p.lastActive >= since),
            inactive: toAdd.filter(p => !p.lastActive || p.lastActive < since),
        };
    }, [data.jiraPeople, data.members, withoutProfile]);

    const openNew = (name = '') => {
        setForm({ id: null, name, startDate: '', endDate: '', policy: 'lebanese', trackingFromYear: '', openingDays: '' });
        setFormError(null);
    };

    const openEdit = (m: TeamMember) => {
        setForm(toForm(m));
        setFormError(null);
    };

    const save = async () => {
        if (!form) return;
        if (!form.name.trim()) return setFormError('Name is required.');
        if (!form.startDate) return setFormError('Start date is required.');
        if (form.endDate && form.endDate < form.startDate) return setFormError('Leaving date must be on or after the start date.');
        const tracking = form.trackingFromYear.trim() ? Number(form.trackingFromYear) : null;
        if (tracking !== null && (!Number.isInteger(tracking) || tracking < parseIsoLocal(form.startDate).getFullYear())) {
            return setFormError('"Track from" must be a year on or after the start year.');
        }
        const opening = tracking === null ? 0 : Number(form.openingDays || 0);
        if (!Number.isFinite(opening) || opening * 2 !== Math.round(opening * 2)) return setFormError('Opening balance must be in half-day steps.');
        setSaving(true);
        try {
            const input = {
                name: form.name.trim(),
                startDate: form.startDate,
                endDate: form.endDate || null,
                policy: form.policy,
                trackingFromYear: tracking,
                openingDays: opening,
            };
            if (form.id === null) await timeOffApi.createMember(input);
            else await timeOffApi.updateMember(form.id, input);
            setForm(null);
            await ctx.reload();
        } catch (e) {
            setFormError(errorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const remove = async (id: number) => {
        setConfirmDeleteId(null);
        try {
            await timeOffApi.deleteMember(id);
            await ctx.reload();
        } catch (e) {
            setActionError(`Delete failed: ${errorMessage(e)}`);
        }
    };

    const editingMember = form?.id != null ? data.members.find(m => m.id === form.id) : null;
    const renaming = editingMember && form && form.name.trim() !== editingMember.name;
    const today = new Date();

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: '1rem', gap: '1rem' }}>
                <p style={{ ...mutedText, margin: 0 }}>
                    Start date sets the length of service for annual leave and sick-pay tiers. Policy chooses the rule set (see Rules).
                </p>
                <button type="button" onClick={() => openNew()} style={{ ...buttonStyle('primary'), marginLeft: 'auto', flexShrink: 0 }}>
                    <Plus size={16} /> Add member
                </button>
            </div>

            <ErrorText>{actionError}</ErrorText>

            {form && (
                <FormBox title={form.id === null ? 'Add member' : 'Edit member'} onClose={() => setForm(null)}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end' }}>
                        <label style={{ ...labelStyle, minWidth: 220 }}>
                            Name
                            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={inputStyle} autoFocus />
                        </label>
                        <label style={labelStyle}>
                            Start date
                            <input type="date" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} style={inputStyle} />
                        </label>
                        <label style={labelStyle}>
                            <span>Leaving date <span style={{ fontWeight: 400 }}>(optional)</span></span>
                            <input type="date" value={form.endDate} min={form.startDate || undefined} onChange={e => setForm({ ...form, endDate: e.target.value })} style={inputStyle} />
                        </label>
                        <label style={labelStyle}>
                            Policy
                            <select value={form.policy} onChange={e => setForm({ ...form, policy: e.target.value as Policy })} style={inputStyle}>
                                <option value="lebanese">{POLICY_LABELS.lebanese}</option>
                                <option value="custom">{POLICY_LABELS.custom}</option>
                            </select>
                        </label>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end', marginTop: '1rem' }}>
                        <label style={{ ...labelStyle, width: 150 }}>
                            Track balances from
                            <input
                                type="number"
                                value={form.trackingFromYear}
                                placeholder={form.startDate ? String(parseIsoLocal(form.startDate).getFullYear()) : 'start year'}
                                onChange={e => setForm({ ...form, trackingFromYear: e.target.value })}
                                style={inputStyle}
                            />
                        </label>
                        <label style={{ ...labelStyle, width: 170 }}>
                            Opening balance (days)
                            <input
                                type="number"
                                step={0.5}
                                value={form.openingDays}
                                disabled={!form.trackingFromYear.trim()}
                                placeholder="0"
                                onChange={e => setForm({ ...form, openingDays: e.target.value })}
                                style={inputStyle}
                            />
                        </label>
                        <div style={{ ...mutedText, fontSize: '0.75rem', flex: 1, minWidth: 260 }}>
                            For people who joined before this system: set the first year to track and the annual-leave days
                            they carried into it from your previous records (negative if they had overdrawn). Earlier years are ignored.
                        </div>
                    </div>
                    {renaming && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.75rem' }}>
                            Renaming also renames all of {editingMember!.name}'s time-off entries and carry-over exceptions.
                        </div>
                    )}
                    <ErrorText>{formError}</ErrorText>
                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
                        <button type="button" onClick={save} disabled={saving} style={buttonStyle('primary', saving)}>
                            {saving ? 'Saving…' : form.id === null ? 'Add member' : 'Save changes'}
                        </button>
                        <button type="button" onClick={() => setForm(null)} style={buttonStyle('ghost')}>Cancel</button>
                    </div>
                </FormBox>
            )}

            {withoutProfile.length > 0 && (
                <div style={{ marginBottom: '1.25rem', padding: '0.75rem 1rem', border: '1px solid rgba(245,158,11,0.4)', borderRadius: '8px', background: 'rgba(245,158,11,0.06)' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginBottom: '0.5rem' }}>
                        These people have time off recorded but no start date:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        {withoutProfile.map(n => (
                            <button key={n} type="button" onClick={() => openNew(n)} style={buttonStyle('secondary')}>
                                <UserPlus size={14} /> {n}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {(fromJira.active.length > 0 || fromJira.inactive.length > 0) && (
                <div style={{ marginBottom: '1.25rem', padding: '0.75rem 1rem', border: '1px solid rgba(99,102,241,0.4)', borderRadius: '8px', background: 'rgba(99,102,241,0.06)' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                        In Jira but not set up for time off. Click a name to add their start date:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        {fromJira.active.map(p => (
                            <button key={p.name} type="button" onClick={() => openNew(p.name)} style={buttonStyle('secondary')}>
                                <UserPlus size={14} /> {p.name}
                            </button>
                        ))}
                        {fromJira.active.length === 0 && <span style={{ ...mutedText, fontSize: '0.8rem' }}>Nobody active in the last year.</span>}
                    </div>
                    {fromJira.inactive.length > 0 && (
                        <div style={{ marginTop: '0.75rem' }}>
                            <button type="button" onClick={() => setShowInactive(v => !v)} style={{ ...buttonStyle('ghost'), padding: 0, fontSize: '0.8rem' }}>
                                {showInactive ? 'Hide' : 'Show'} {fromJira.inactive.length} not active in Jira in the last year
                            </button>
                            {showInactive && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
                                    {fromJira.inactive.map(p => (
                                        <button key={p.name} type="button" onClick={() => openNew(p.name)} style={buttonStyle('ghost')}>
                                            <UserPlus size={14} /> {p.name}
                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                                {p.lastActive ? ` · last seen ${formatShortDate(p.lastActive)}` : ''}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {data.members.length === 0 ? (
                <EmptyState>No team members yet.</EmptyState>
            ) : (
                <div className="table-container" style={{ marginTop: 0 }}>
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Start date</th>
                                <th>Leaving date</th>
                                <th>
                                    Service today
                                    <HelpTip>Completed service from the start date to today, or to the leaving date if they have left.</HelpTip>
                                </th>
                                <th>
                                    Tracked from
                                    <HelpTip>
                                        First year whose balance is calculated here: the start year, or a later year set when they joined before
                                        this system. The opening balance is the annual leave they carried into that year.
                                    </HelpTip>
                                </th>
                                <th>
                                    Policy
                                    <HelpTip>The rule set used for their annual-leave and sick-leave entitlement. Both are described under Rules.</HelpTip>
                                </th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.members.map(m => (
                                <tr key={m.id}>
                                    <td style={{ fontWeight: 600 }}>{m.name}</td>
                                    <td>{formatShortDate(m.startDate)}</td>
                                    <td>{m.endDate ? formatShortDate(m.endDate) : <span style={{ color: 'var(--text-muted)' }}>–</span>}</td>
                                    <td>{formatService(m.startDate, m.endDate && parseIsoLocal(m.endDate) < today ? parseIsoLocal(m.endDate) : today)}</td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                        {firstTrackedYear(m)}
                                        {m.trackingFromYear !== null && (
                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> · opening {formatDays(m.openingDays)}</span>
                                        )}
                                    </td>
                                    <td><Pill color={m.policy === 'custom' ? '#0ea5e9' : '#10b981'}>{POLICY_LABELS[m.policy]}</Pill></td>
                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                        {confirmDeleteId !== m.id && (
                                            <button type="button" onClick={() => openEdit(m)} style={buttonStyle('ghost')} title="Edit">
                                                <Pencil size={15} />
                                            </button>
                                        )}
                                        <ConfirmDelete
                                            confirming={confirmDeleteId === m.id}
                                            onAsk={() => setConfirmDeleteId(m.id)}
                                            onConfirm={() => remove(m.id)}
                                            onCancel={() => setConfirmDeleteId(null)}
                                            icon={<Trash2 size={15} />}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
                Set a leaving date rather than removing someone who left — their history and final balance stay visible.
                Removing a member keeps their time-off entries but drops their start date and policy, and unlinks their login.
            </div>
        </div>
    );
};

export default MembersPanel;
