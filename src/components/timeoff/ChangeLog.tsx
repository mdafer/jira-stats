import React, { useState } from 'react';
import { History, ChevronDown, ChevronRight } from 'lucide-react';
import type { LeaveRules, PublicHoliday, TimeOffLogEntry } from '../../services/timeOffService';
import { describeChanges, formatDays, formatEntryDates, groupHolidays } from '../../utils/timeOffUtils';
import { POLICY_LABELS } from '../../utils/leavePolicy';
import { formatShortDate, num } from './styles';

const formatTimestamp = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const ENTITY_LABELS: Record<TimeOffLogEntry['entity'], string> = {
    entry: 'Time off',
    member: 'Member',
    carryover: 'Carry-over',
    setting: 'Rules',
    closure: 'Year closing',
    user: 'Login account',
};

const ROLE_NAMES: Record<string, string> = { admin: 'Admin', hr: 'HR', member: 'Member' };

/** Subject column + human-readable details for one log row. */
const describeUnsafe = (l: TimeOffLogEntry): { subject: string; detail: string } => {
    const subj = l.after || l.before || {};
    switch (l.entity) {
        case 'entry': {
            if (l.action === 'update') {
                const changes = describeChanges(l.before, l.after);
                return { subject: subj.member, detail: changes.length ? changes.join(' · ') : 'No field changes' };
            }
            return {
                subject: subj.member,
                detail: `${subj.type}, ${formatEntryDates(subj)}, ${formatDays(subj.days)}${subj.note ? ` — "${subj.note}"` : ''}`,
            };
        }
        case 'member': {
            const show = (m: { startDate: string; endDate?: string | null; policy: 'lebanese' | 'custom' }) =>
                `started ${formatShortDate(m.startDate)}${m.endDate ? `, left ${formatShortDate(m.endDate)}` : ''}, ${POLICY_LABELS[m.policy] || m.policy}`;
            const tracking = (m: { trackingFromYear?: number | null; openingDays?: number }) =>
                m.trackingFromYear == null ? 'from start' : `from ${m.trackingFromYear}, opening ${formatDays(m.openingDays ?? 0)}`;
            if (l.action === 'update') {
                const b = l.before, a = l.after, changes: string[] = [];
                if (b.name !== a.name) changes.push(`Name: ${b.name} → ${a.name}`);
                if (b.startDate !== a.startDate) changes.push(`Start date: ${formatShortDate(b.startDate)} → ${formatShortDate(a.startDate)}`);
                if (b.policy !== a.policy) changes.push(`Policy: ${POLICY_LABELS[b.policy as 'lebanese'] || b.policy} → ${POLICY_LABELS[a.policy as 'lebanese'] || a.policy}`);
                if ((b.endDate ?? null) !== (a.endDate ?? null)) {
                    changes.push(`Leaving date: ${b.endDate ? formatShortDate(b.endDate) : 'none'} → ${a.endDate ? formatShortDate(a.endDate) : 'none'}`);
                }
                if (tracking(b) !== tracking(a)) changes.push(`Tracked ${tracking(b)} → ${tracking(a)}`);
                return { subject: a.name, detail: changes.join(' · ') || 'No field changes' };
            }
            return { subject: subj.name, detail: show(subj) };
        }
        case 'carryover': {
            const span = `${subj.year} → ${subj.year + 1}`;
            if (l.action === 'update') {
                const parts = [`${span}: ${num(l.before.days)} → ${num(l.after.days)} days`];
                if (l.before.note !== l.after.note) parts.push(`Reason: "${l.after.note}"`);
                return { subject: subj.member, detail: parts.join(' · ') };
            }
            return { subject: subj.member, detail: `${span}: ${num(subj.days)} days — "${subj.note}"` };
        }
        case 'closure': {
            const rows: unknown[] = subj.rows || [];
            return l.action === 'delete'
                ? { subject: '—', detail: `Reopened ${subj.year} (had been closed by ${subj.closedBy})` }
                : { subject: '—', detail: `Closed ${subj.year} — balances frozen for ${rows.length} member${rows.length === 1 ? '' : 's'}` };
        }
        case 'user': {
            if (subj.event) return { subject: subj.username, detail: subj.event[0].toUpperCase() + subj.event.slice(1) };
            const show = (u: typeof subj) =>
                `${u.displayName}, ${ROLE_NAMES[u.role] || u.role}${u.memberName ? `, linked to ${u.memberName}` : ''}${u.disabled ? ', disabled' : ''}`;
            if (l.action === 'update' && l.before) {
                const b = l.before, a = l.after, changes: string[] = [];
                if (b.displayName !== a.displayName) changes.push(`Name: ${b.displayName} → ${a.displayName}`);
                if (b.role !== a.role) changes.push(`Role: ${ROLE_NAMES[b.role] || b.role} → ${ROLE_NAMES[a.role] || a.role}`);
                if ((b.memberName ?? null) !== (a.memberName ?? null)) changes.push(`Linked member: ${b.memberName || 'none'} → ${a.memberName || 'none'}`);
                if (!!b.disabled !== !!a.disabled) changes.push(a.disabled ? 'Disabled' : 'Re-enabled');
                return { subject: a.username, detail: changes.join(' · ') || 'No field changes' };
            }
            return { subject: subj.username, detail: show(subj) };
        }
        case 'setting': {
            if (subj.key === 'publicHolidays') {
                const before: PublicHoliday[] = l.before?.value || [];
                const after: PublicHoliday[] = l.after?.value || [];
                const at = (h: PublicHoliday) => `${h.date}|${h.name}`;
                const repeats = (h: PublicHoliday) => h.recurring ? `every year${h.untilYear ? ` until ${h.untilYear}` : ''}` : 'one-time';
                const prev = new Map(before.map(h => [at(h), h]));
                const next = new Map(after.map(h => [at(h), h]));
                const added = after.filter(h => !prev.has(at(h)));
                const removed = before.filter(h => !next.has(at(h)));
                const changed = after.filter(h => prev.has(at(h)) && repeats(prev.get(at(h))!) !== repeats(h));
                // Consecutive dates of one holiday read as one range, e.g. "Year-end closure (24 Dec – 28 Dec 2026, every year)".
                const range = (g: { from: string; to: string }) => g.from === g.to ? formatShortDate(g.from) : formatEntryDates({ startDate: g.from, endDate: g.to });
                const list = (hs: PublicHoliday[]) => groupHolidays(hs)
                    .map(g => `${g.name} (${range(g)}${g.items[0].recurring ? `, ${repeats(g.items[0])}` : ''})`).join(', ');
                const changes = groupHolidays(changed)
                    .map(g => `${g.name} (${range(g)}): ${repeats(prev.get(at(g.items[0]))!)} → ${repeats(g.items[0])}`).join(', ');
                const parts = [
                    added.length ? `Added ${list(added)}` : '',
                    removed.length ? `Removed ${list(removed)}` : '',
                    changed.length ? `Changed ${changes}` : '',
                ].filter(Boolean);
                return { subject: '—', detail: `Public holidays — ${parts.join(' · ') || 'no changes'}` };
            }
            if (subj.key === 'workDays') {
                const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                const week = (d: number[] | undefined) => (d || []).map(i => names[i]).join(', ');
                return { subject: '—', detail: `Work week: ${week(l.before?.value)} → ${week(l.after?.value)}` };
            }
            if (subj.key === 'carryoverCap') {
                return { subject: '—', detail: `Carry-over cap: ${num(l.before?.value)} → ${num(l.after?.value)} days` };
            }
            const b = l.before?.value, a = l.after?.value, parts: string[] = [];
            const annual = (r: LeaveRules) => r.annualTiers.map(t => `${t.minYears}y: ${num(t.days)}d`).join(', ');
            const sick = (r: LeaveRules) => r.sickTiers.map(t => `${t.minMonths}mo: ${num(t.fullPayDays)}/${num(t.halfPayDays)}`).join(', ');
            if (annual(b) !== annual(a)) parts.push(`Annual tiers: ${annual(b)} → ${annual(a)}`);
            if (sick(b) !== sick(a)) parts.push(`Sick tiers (full/half): ${sick(b)} → ${sick(a)}`);
            return { subject: '—', detail: `Custom rules — ${parts.join(' · ') || 'no tier changes'}` };
        }
    }
};

/** A malformed or legacy log row must never take down the whole page. */
const describe = (l: TimeOffLogEntry): { subject: string; detail: string } => {
    try {
        return describeUnsafe(l);
    } catch {
        const subj = l.after || l.before || {};
        return { subject: subj.member || subj.name || '—', detail: 'Details unavailable for this change' };
    }
};

const ChangeLog: React.FC<{ year: number; log: TimeOffLogEntry[] }> = ({ year, log }) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="card glass-morphism">
            <button
                type="button"
                onClick={() => setOpen(s => !s)}
                style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, width: '100%' }}
            >
                <History color="#6366f1" />
                <h3 style={{ margin: 0 }}>Change Log — {year}</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {log.length} change{log.length === 1 ? '' : 's'} · includes all member, rule and account changes
                </span>
                <span style={{ marginLeft: 'auto', color: 'var(--text-muted)' }}>{open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</span>
            </button>
            {open && (log.length === 0 ? (
                <div style={{ padding: '1.5rem 0 0', color: 'var(--text-muted)', fontSize: '0.875rem' }}>No changes recorded for {year}.</div>
            ) : (
                <div className="table-container" style={{ marginTop: '1rem', maxHeight: 480, overflowY: 'auto' }}>
                    <table>
                        <thead>
                            <tr>
                                <th>When</th>
                                <th>By</th>
                                <th>What</th>
                                <th>Action</th>
                                <th>Member</th>
                                <th>Details</th>
                            </tr>
                        </thead>
                        <tbody>
                            {log.map(l => {
                                const { subject, detail } = describe(l);
                                const color = l.action === 'create' ? 'var(--success)' : l.action === 'delete' ? 'var(--danger)' : 'var(--accent)';
                                const label = l.entity === 'closure'
                                    ? (l.action === 'delete' ? 'Reopened' : 'Closed')
                                    : l.action === 'create' ? 'Added' : l.action === 'delete' ? 'Deleted' : 'Edited';
                                return (
                                    <tr key={l.id}>
                                        <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{formatTimestamp(l.changedAt)}</td>
                                        <td style={{ whiteSpace: 'nowrap' }}>{l.changedBy || <span style={{ color: 'var(--text-muted)' }}>unknown</span>}</td>
                                        <td style={{ whiteSpace: 'nowrap' }}>{ENTITY_LABELS[l.entity]}</td>
                                        <td><span style={{ color, fontWeight: 600 }}>{label}</span></td>
                                        <td style={{ whiteSpace: 'nowrap' }}>{subject}</td>
                                        <td>{detail}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ))}
        </div>
    );
};

export default ChangeLog;
