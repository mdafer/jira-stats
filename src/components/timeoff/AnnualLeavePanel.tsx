import React, { useMemo, useState } from 'react';
import { Pencil, AlertTriangle, Lock, Unlock } from 'lucide-react';
import { timeOffApi } from '../../services/timeOffService';
import { ANNUAL_LEAVE_TYPE, POLICY_LABELS, formatService, noBalanceReason, type YearBalance } from '../../utils/leavePolicy';
import { closureRowsFor, computeBalanceRows, type MemberBalanceRow, type TimeOffCtx } from './context';
import { EmptyState, ErrorText, HelpTip, Pill } from './ui';
import { buttonStyle, errorMessage, formatShortDate, inputStyle, labelStyle, mutedText, num } from './styles';

const segmentTitle = (b: YearBalance) =>
    b.entitlement.segments.map(s => `${formatShortDate(s.from)} – ${formatShortDate(s.to)}: ${s.rate} days/yr`).join('\n');

const AnnualLeavePanel: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data, year, canEdit } = ctx;
    const cap = data.settings.carryoverCap;
    const closure = data.closures.find(c => c.year === year) || null;
    const latestClosed = data.closures.reduce<number | null>((m, c) => (m === null || c.year > m ? c.year : m), null);
    const canClose = canEdit && !closure && year < new Date().getFullYear() && (latestClosed === null || year === latestClosed + 1);
    const canReopen = canEdit && !!closure && year === latestClosed;
    const [confirming, setConfirming] = useState<'close' | 'reopen' | null>(null);
    const [editing, setEditing] = useState<{ member: string; days: string; note: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const rows = useMemo(() => computeBalanceRows(data, year), [data, year]);

    // Annual leave recorded for people without a start date can't be checked against an entitlement.
    const unprofiled = useMemo(() => {
        const names = new Set(data.entries.filter(e => e.year === year && e.type === ANNUAL_LEAVE_TYPE && !ctx.membersByName.has(e.member)).map(e => e.member));
        return Array.from(names).sort();
    }, [data.entries, year, ctx.membersByName]);

    const toggleClosed = async () => {
        setSaving(true);
        setError(null);
        try {
            if (closure) await timeOffApi.reopenYear(year);
            else await timeOffApi.closeYear(year, closureRowsFor(data, year));
            setConfirming(null);
            await ctx.reload();
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const startEdit = (row: MemberBalanceRow) => {
        const b = row.balance!;
        setEditing({ member: row.member.name, days: String(b.carryOut), note: b.carryOutOverride?.note || '' });
        setError(null);
    };

    const saveException = async () => {
        if (!editing) return;
        setSaving(true);
        try {
            await timeOffApi.upsertCarryover({ member: editing.member, year, days: Number(editing.days), note: editing.note.trim() });
            setEditing(null);
            await ctx.reload();
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const removeException = async (id: number) => {
        try {
            await timeOffApi.deleteCarryover(id);
            setEditing(null);
            await ctx.reload();
        } catch (e) {
            setError(errorMessage(e));
        }
    };

    if (data.members.length === 0) {
        return (
            <EmptyState>
                {canEdit
                    ? <>Add team members with their start date under <strong>Members</strong> to see annual leave entitlements.</>
                    : 'Your account is not linked to a team member yet, so there is no balance to show. Ask an admin to link it.'}
            </EmptyState>
        );
    }

    return (
        <div>
            <p style={{ ...mutedText, marginBottom: '1rem' }}>
                Entitlement for {year} from each member's start date and policy (prorated for joiners and tier changes).
                Only <strong>{ANNUAL_LEAVE_TYPE}</strong> is deducted. Unused days carry over up to {num(data.settings.carryoverCap)} day{data.settings.carryoverCap === 1 ? '' : 's'};
                a deficit carries in full. Set an exception to carry a different amount.
            </p>

            {closure ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', fontSize: '0.85rem', marginBottom: '1rem', padding: '0.6rem 0.8rem', borderRadius: 8, background: 'rgba(148,163,184,0.1)' }}>
                    <Lock size={15} />
                    <span>
                        {year} is <strong>closed</strong> — these are the figures frozen by {closure.closedBy} on {new Date(closure.closedAt).toLocaleDateString()}.
                        Later rule or policy changes don't alter them.
                    </span>
                    {canReopen && confirming !== 'reopen' && (
                        <button type="button" onClick={() => setConfirming('reopen')} style={{ ...buttonStyle('ghost'), marginLeft: 'auto' }}>
                            <Unlock size={14} /> Reopen {year}
                        </button>
                    )}
                    {confirming === 'reopen' && (
                        <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginLeft: 'auto' }}>
                            Figures will be recalculated from today's rules.
                            <button type="button" onClick={toggleClosed} disabled={saving} style={buttonStyle('danger', saving)}>Reopen</button>
                            <button type="button" onClick={() => setConfirming(null)} style={buttonStyle('ghost')}>Cancel</button>
                        </span>
                    )}
                </div>
            ) : canEdit && year < new Date().getFullYear() && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', fontSize: '0.85rem', marginBottom: '1rem', padding: '0.6rem 0.8rem', borderRadius: 8, background: 'rgba(245,158,11,0.08)' }}>
                    <AlertTriangle size={15} color="var(--warning)" />
                    <span>
                        {year} is still open, so its figures follow the current rules. Close it once it is final to freeze the balances
                        and lock its entries.
                        {!canClose && latestClosed !== null && year > latestClosed + 1 && <> Close {latestClosed + 1} first — years are closed in order.</>}
                    </span>
                    {canClose && confirming !== 'close' && (
                        <button type="button" onClick={() => setConfirming('close')} style={{ ...buttonStyle('primary'), marginLeft: 'auto' }}>
                            <Lock size={14} /> Close {year}
                        </button>
                    )}
                    {confirming === 'close' && (
                        <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginLeft: 'auto' }}>
                            Freeze the balances below?
                            <button type="button" onClick={toggleClosed} disabled={saving} style={buttonStyle('primary', saving)}>Close year</button>
                            <button type="button" onClick={() => setConfirming(null)} style={buttonStyle('ghost')}>Cancel</button>
                        </span>
                    )}
                </div>
            )}

            {unprofiled.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--warning)', marginBottom: '1rem' }}>
                    <AlertTriangle size={14} /> Annual leave recorded for {unprofiled.join(', ')} — no start date on file, so no balance. Add them under Members.
                </div>
            )}

            <ErrorText>{error}</ErrorText>

            <div className="table-container" style={{ marginTop: 0 }}>
                <table>
                    <thead>
                        <tr>
                            <th>Member</th>
                            <th>Policy</th>
                            <th>
                                Service (31 Dec)
                                <HelpTip>Completed service at the end of {year}, from the start date. It decides which annual-leave tier applies.</HelpTip>
                            </th>
                            <th>
                                Entitlement
                                <HelpTip>
                                    Days earned for the <strong>whole of {year}</strong> under the member's rule set. Prorated day by day when they
                                    join or leave during the year, or reach a higher tier on their work anniversary — hover a figure to see the periods.
                                    Rounded to the nearest half day.
                                </HelpTip>
                            </th>
                            <th>
                                Carried in
                                <HelpTip>
                                    Days brought from {year - 1}: unused days up to the cap of {num(cap)}, a deficit in full, or the exception set
                                    for that year. In the first tracked year it is the opening balance entered under Members.
                                </HelpTip>
                            </th>
                            <th>
                                Taken
                                <HelpTip>{ANNUAL_LEAVE_TYPE} entries with dates in {year}. Other types (sick, personal, …) are not deducted.</HelpTip>
                            </th>
                            <th>
                                Booked (TBD)
                                <HelpTip>{ANNUAL_LEAVE_TYPE} recorded without dates yet. Already deducted, so the balance is never overstated.</HelpTip>
                            </th>
                            <th>
                                Remaining
                                <HelpTip>
                                    Entitlement + Carried in − Taken − Booked. It uses the <strong>full year's</strong> entitlement, not only what has
                                    been earned up to today. For someone leaving in {year}, it is what is owed (or owed back) on their last day.
                                </HelpTip>
                            </th>
                            <th>
                                Carries to {year + 1}
                                <HelpTip>
                                    What moves into {year + 1}: Remaining up to the cap of {num(cap)} day{cap === 1 ? '' : 's'}, or the full deficit if
                                    negative. A carry-over exception (pencil) replaces this for one person.
                                </HelpTip>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => {
                            const b = row.balance;
                            const isEditing = editing?.member === row.member.name;
                            return (
                                <React.Fragment key={row.member.id}>
                                    <tr>
                                        <td style={{ fontWeight: 600 }}>
                                            {row.member.name}
                                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                                                since {formatShortDate(row.member.startDate)}
                                                {row.member.endDate && <> · left {formatShortDate(row.member.endDate)}</>}
                                            </div>
                                        </td>
                                        <td><Pill color={row.member.policy === 'custom' ? '#0ea5e9' : '#10b981'}>{POLICY_LABELS[row.member.policy]}</Pill></td>
                                        <td style={{ whiteSpace: 'nowrap' }}>{formatService(row.member.startDate, new Date(year, 11, 31))}</td>
                                        {!b ? (
                                            <td colSpan={6} style={{ color: 'var(--text-muted)' }}>{noBalanceReason(row.member, year) || '–'}</td>
                                        ) : (
                                            <>
                                                <td title={b.closed ? 'Frozen when the year was closed' : segmentTitle(b)} style={{ whiteSpace: 'nowrap' }}>
                                                    {num(b.entitlement.days)}
                                                    {b.entitlement.prorated && <span style={{ fontSize: '0.7rem', color: 'var(--accent)', marginLeft: '0.35rem' }}>prorated</span>}
                                                </td>
                                                <td title={b.openingBalance ? 'Opening balance entered when tracking started' : b.carriedInOverride ? `Exception: ${b.carriedInOverride.note}` : undefined}>
                                                    {num(b.carriedIn)}
                                                    {b.openingBalance && <span style={{ fontSize: '0.7rem', color: 'var(--accent)', marginLeft: '0.35rem' }}>opening</span>}
                                                    {!b.openingBalance && b.carriedInOverride && <span style={{ fontSize: '0.7rem', color: 'var(--warning)', marginLeft: '0.35rem' }}>exception</span>}
                                                </td>
                                                <td>{num(b.taken)}</td>
                                                <td style={{ color: b.booked ? 'var(--warning)' : 'var(--text-muted)' }}>{b.booked ? num(b.booked) : '–'}</td>
                                                <td style={{ fontWeight: 700, color: b.remaining < 0 ? 'var(--danger)' : undefined }}>
                                                    {num(b.remaining)}
                                                    {b.leftThisYear && (
                                                        <div style={{ fontSize: '0.7rem', fontWeight: 400, color: 'var(--text-muted)' }}>
                                                            {b.remaining < 0 ? 'owed back on leaving' : 'to settle on leaving'}
                                                        </div>
                                                    )}
                                                </td>
                                                <td style={{ whiteSpace: 'nowrap' }}>
                                                    <span title={b.carryOutOverride ? `Exception (default ${num(b.carryOutDefault)}): ${b.carryOutOverride.note}` : 'Default carry-over rule'}>
                                                        {num(b.carryOut)}
                                                    </span>
                                                    {b.carryOutOverride && <Pill color="#f59e0b" title={b.carryOutOverride.note}>exception</Pill>}
                                                    {canEdit && !b.closed && !b.leftThisYear && (
                                                        <button type="button" onClick={() => startEdit(row)} style={buttonStyle('ghost')} title="Set a carry-over exception">
                                                            <Pencil size={14} />
                                                        </button>
                                                    )}
                                                </td>
                                            </>
                                        )}
                                    </tr>
                                    {isEditing && b && (
                                        <tr>
                                            <td colSpan={9} style={{ background: 'rgba(99,102,241,0.06)' }}>
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end' }}>
                                                    <div style={{ ...mutedText, fontSize: '0.8rem', alignSelf: 'center' }}>
                                                        Carry-over exception for <strong style={{ color: 'white' }}>{row.member.name}</strong>, {year} → {year + 1}.
                                                        Default rule gives {num(b.carryOutDefault)}.
                                                    </div>
                                                    <label style={{ ...labelStyle, width: 120 }}>
                                                        Days carried
                                                        <input type="number" step={0.5} value={editing.days} onChange={e => setEditing({ ...editing, days: e.target.value })} style={inputStyle} />
                                                    </label>
                                                    <label style={{ ...labelStyle, flex: 1, minWidth: 240 }}>
                                                        Reason (required)
                                                        <input value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })} placeholder="e.g. Approved by manager — project deadline" style={inputStyle} />
                                                    </label>
                                                    <button type="button" onClick={saveException} disabled={saving} style={buttonStyle('primary', saving)}>
                                                        {saving ? 'Saving…' : 'Save exception'}
                                                    </button>
                                                    {b.carryOutOverride && (
                                                        <button type="button" onClick={() => removeException(b.carryOutOverride!.id)} style={buttonStyle('danger')}>
                                                            Remove exception
                                                        </button>
                                                    )}
                                                    <button type="button" onClick={() => setEditing(null)} style={buttonStyle('ghost')}>Cancel</button>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default AnnualLeavePanel;
