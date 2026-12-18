import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileCheck2, FileX2, AlertTriangle } from 'lucide-react';
import { POLICY_LABELS, SICK_TYPE, sickTierLabel } from '../../utils/leavePolicy';
import { formatEntryDates } from '../../utils/timeOffUtils';
import { computeSickRows, type TimeOffCtx } from './context';
import { EmptyState, HelpTip, Pill } from './ui';
import { mutedText, num } from './styles';

const SickLeavePanel: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data, year } = ctx;
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [onlyWithSickLeave, setOnlyWithSickLeave] = useState(false);

    const allRows = useMemo(() => computeSickRows(data, year), [data, year]);
    const rows = onlyWithSickLeave ? allRows.filter(r => r.summary.total > 0) : allRows;

    const unprofiled = useMemo(() => {
        const names = new Set(data.entries.filter(e => e.year === year && e.type === SICK_TYPE && !ctx.membersByName.has(e.member)).map(e => e.member));
        return Array.from(names).sort();
    }, [data.entries, year, ctx.membersByName]);

    const totals = allRows.reduce(
        (t, r) => ({
            total: t.total + r.summary.total,
            full: t.full + r.summary.fullPay,
            half: t.half + r.summary.halfPay,
            unpaid: t.unpaid + r.summary.unpaid,
            missing: t.missing + r.summary.missingReports,
        }),
        { total: 0, full: 0, half: 0, unpaid: 0, missing: 0 },
    );

    const toggle = (name: string) =>
        setExpanded(prev => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        });

    if (data.members.length === 0) {
        return <EmptyState>Add team members with their start date under <strong>Members</strong> to see sick-leave coverage.</EmptyState>;
    }

    return (
        <div>
            <p style={{ ...mutedText, marginBottom: '1rem' }}>
                Sick leave in {year} split into full pay, half pay and unpaid, using each member's policy and service length on the first day of each
                sick leave. Allowances are per calendar year; days are working days.
            </p>

            <div style={{ display: 'flex', gap: '1.5rem', marginBottom: '1rem', fontSize: '0.85rem', color: 'var(--text-muted)', flexWrap: 'wrap', alignItems: 'center' }}>
                <span>Sick days: <strong style={{ color: 'white' }}>{num(totals.total)}</strong></span>
                <span>Full pay: <strong style={{ color: 'white' }}>{num(totals.full)}</strong></span>
                <span>Half pay: <strong style={{ color: 'white' }}>{num(totals.half)}</strong></span>
                <span>Unpaid: <strong style={{ color: totals.unpaid ? 'var(--danger)' : 'white' }}>{num(totals.unpaid)}</strong></span>
                <span>Missing medical reports: <strong style={{ color: totals.missing ? 'var(--warning)' : 'white' }}>{totals.missing}</strong></span>
                <label style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={onlyWithSickLeave} onChange={e => setOnlyWithSickLeave(e.target.checked)} style={{ accentColor: 'var(--primary)' }} />
                    Only members with sick leave
                </label>
            </div>

            {unprofiled.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--warning)', marginBottom: '1rem' }}>
                    <AlertTriangle size={14} /> Sick leave recorded for {unprofiled.join(', ')} — no start date on file, so coverage can't be calculated. Add them under Members.
                </div>
            )}

            <div className="table-container" style={{ marginTop: 0 }}>
                <table>
                    <thead>
                        <tr>
                            <th>Member</th>
                            <th>
                                Policy · tier now
                                <HelpTip>The rule set and the sick-leave tier that applies today (or on 31 Dec for a past year), from completed months of service.</HelpTip>
                            </th>
                            <th>
                                Sick days
                                <HelpTip>All dated {SICK_TYPE} entries in {year}. Entries without dates are not counted here.</HelpTip>
                            </th>
                            <th>
                                Full pay (used / allowed)
                                <HelpTip>
                                    Sick days paid in full this year, against the yearly full-pay allowance of the current tier. Entries are applied
                                    in date order, each using the tier on its start date; the allowance is shared by all entries of the year.
                                </HelpTip>
                            </th>
                            <th>
                                Half pay (used / allowed)
                                <HelpTip>Days paid at 50% once the full-pay allowance is used up, against the current tier's half-pay allowance.</HelpTip>
                            </th>
                            <th>
                                Unpaid
                                <HelpTip>Sick days beyond both allowances for the year.</HelpTip>
                            </th>
                            <th>
                                Medical reports
                                <HelpTip>Whether a medical report has been marked as received for each sick-leave entry.</HelpTip>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(({ member, rules, summary }) => {
                            const tier = rules.sickTiers[summary.currentTierIndex];
                            const open = expanded.has(member.name);
                            const hasSick = summary.allocations.length > 0;
                            return (
                                <React.Fragment key={member.id}>
                                    <tr onClick={() => hasSick && toggle(member.name)} style={{ cursor: hasSick ? 'pointer' : 'default' }}>
                                        <td style={{ fontWeight: 600 }}>
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                                {hasSick ? (open ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : <span style={{ width: 16 }} />}
                                                {member.name}
                                            </span>
                                        </td>
                                        <td style={{ fontSize: '0.8rem' }}>
                                            {POLICY_LABELS[member.policy]}
                                            <div style={{ color: 'var(--text-muted)' }}>{sickTierLabel(rules.sickTiers, summary.currentTierIndex)}</div>
                                        </td>
                                        <td>{num(summary.total)}</td>
                                        <td>{num(summary.fullPay)} / {num(tier.fullPayDays)}</td>
                                        <td>{num(summary.halfPay)} / {num(tier.halfPayDays)}</td>
                                        <td style={{ color: summary.unpaid ? 'var(--danger)' : 'var(--text-muted)', fontWeight: summary.unpaid ? 700 : 400 }}>
                                            {summary.unpaid ? num(summary.unpaid) : '–'}
                                        </td>
                                        <td>
                                            {!hasSick ? <span style={{ color: 'var(--text-muted)' }}>–</span>
                                                : summary.missingReports ? <Pill color="#f59e0b">{summary.missingReports} missing</Pill>
                                                    : <Pill color="#10b981">All received</Pill>}
                                        </td>
                                    </tr>
                                    {open && (
                                        <tr>
                                            <td colSpan={7} style={{ background: 'rgba(15,23,42,0.45)', padding: '0.5rem 1rem 1rem 2.25rem' }}>
                                                <table>
                                                    <thead>
                                                        <tr>
                                                            <th>Dates</th>
                                                            <th>Days</th>
                                                            <th>Tier at the time</th>
                                                            <th>Full pay</th>
                                                            <th>Half pay</th>
                                                            <th>Unpaid</th>
                                                            <th>Medical report</th>
                                                            <th>Note</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {summary.allocations.map(a => (
                                                            <tr key={a.entry.id}>
                                                                <td style={{ whiteSpace: 'nowrap' }}>{formatEntryDates(a.entry)}</td>
                                                                <td>{num(a.entry.days)}</td>
                                                                <td style={{ fontSize: '0.8rem' }}>{sickTierLabel(rules.sickTiers, a.tierIndex)}</td>
                                                                <td>{a.fullPay ? num(a.fullPay) : '–'}</td>
                                                                <td>{a.halfPay ? num(a.halfPay) : '–'}</td>
                                                                <td style={{ color: a.unpaid ? 'var(--danger)' : undefined }}>{a.unpaid ? num(a.unpaid) : '–'}</td>
                                                                <td>
                                                                    {a.entry.medicalReport ? (
                                                                        <span style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center', color: 'var(--success)' }}>
                                                                            <FileCheck2 size={15} /> {a.entry.medicalReportRef || 'Received'}
                                                                        </span>
                                                                    ) : (
                                                                        <span style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center', color: 'var(--warning)' }}>
                                                                            <FileX2 size={15} /> Missing
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td style={{ color: a.entry.note ? undefined : 'var(--text-muted)' }}>{a.entry.note || '–'}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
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

export default SickLeavePanel;
