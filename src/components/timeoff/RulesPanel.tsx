import React, { useMemo, useState } from 'react';
import { Scale, Pencil, Plus, Trash2, RotateCcw, CalendarOff } from 'lucide-react';
import { timeOffApi, type LeaveRules, type Policy, type PublicHoliday } from '../../services/timeOffService';
import { ANNUAL_LEAVE_TYPE, POLICY_LABELS, annualTierLabel, daysAsMonths, sickTierLabel } from '../../utils/leavePolicy';
import type { TimeOffCtx } from './context';
import { ErrorText, Pill } from './ui';
import { buttonStyle, errorMessage, formatShortDate, inputStyle, labelStyle, mutedText, num } from './styles';
import { formatEntryDates, parseIsoLocal, toIsoDate, workDaysBetween } from '../../utils/timeOffUtils';

const smallInput: React.CSSProperties = { ...inputStyle, width: 80, padding: '0.35rem 0.5rem' };

const sectionTitle: React.CSSProperties = {
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    margin: '1.25rem 0 0.4rem',
};

/** Read-only view of one rule set. */
const RulesTables: React.FC<{ rules: LeaveRules }> = ({ rules }) => (
    <>
        <div style={sectionTitle}>Annual leave (working days per year)</div>
        <table>
            <thead><tr><th>Years of service</th><th>Days</th></tr></thead>
            <tbody>
                {rules.annualTiers.map((t, i) => (
                    <tr key={i}><td>{annualTierLabel(rules.annualTiers, i)}</td><td>{num(t.days)}</td></tr>
                ))}
            </tbody>
        </table>
        <div style={sectionTitle}>Sick leave pay coverage (per calendar year)</div>
        <table>
            <thead><tr><th>Years of service</th><th>Full pay (100%)</th><th>Half pay (50%)</th><th>Total paid</th></tr></thead>
            <tbody>
                {rules.sickTiers.map((t, i) => {
                    const total = t.fullPayDays + t.halfPayDays;
                    return (
                        <tr key={i}>
                            <td>{sickTierLabel(rules.sickTiers, i)}</td>
                            <td>{daysAsMonths(t.fullPayDays)}</td>
                            <td>{daysAsMonths(t.halfPayDays)}</td>
                            <td>{total === 0 ? <span style={{ color: 'var(--text-muted)' }}>Not yet eligible</span> : daysAsMonths(total)}</td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    </>
);

/** Editable tables for the custom rule set. */
const RulesEditor: React.FC<{ draft: LeaveRules; onChange: (r: LeaveRules) => void }> = ({ draft, onChange }) => {
    const setAnnual = (i: number, patch: Partial<LeaveRules['annualTiers'][number]>) =>
        onChange({ ...draft, annualTiers: draft.annualTiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
    const setSick = (i: number, patch: Partial<LeaveRules['sickTiers'][number]>) =>
        onChange({ ...draft, sickTiers: draft.sickTiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
    const numVal = (v: string) => (v === '' ? NaN : Number(v));

    return (
        <>
            <div style={sectionTitle}>Annual leave — tier applies from N completed years</div>
            <table>
                <thead><tr><th>From (years)</th><th>Days per year</th><th></th></tr></thead>
                <tbody>
                    {draft.annualTiers.map((t, i) => (
                        <tr key={i}>
                            <td><input type="number" min={0} step={1} value={Number.isNaN(t.minYears) ? '' : t.minYears} disabled={i === 0} onChange={e => setAnnual(i, { minYears: numVal(e.target.value) })} style={smallInput} /></td>
                            <td><input type="number" min={0} step={0.5} value={Number.isNaN(t.days) ? '' : t.days} onChange={e => setAnnual(i, { days: numVal(e.target.value) })} style={smallInput} /></td>
                            <td>{i > 0 && <button type="button" onClick={() => onChange({ ...draft, annualTiers: draft.annualTiers.filter((_, j) => j !== i) })} style={buttonStyle('ghost')} title="Remove tier"><Trash2 size={14} /></button>}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <button
                type="button"
                onClick={() => {
                    const last = draft.annualTiers[draft.annualTiers.length - 1];
                    onChange({ ...draft, annualTiers: [...draft.annualTiers, { minYears: (last?.minYears || 0) + 5, days: last?.days || 0 }] });
                }}
                style={{ ...buttonStyle('ghost'), marginTop: '0.25rem' }}
            >
                <Plus size={14} /> Add tier
            </button>

            <div style={sectionTitle}>Sick leave — tier applies from N completed months</div>
            <table>
                <thead><tr><th>From (months)</th><th>Full pay days</th><th>Half pay days</th><th></th></tr></thead>
                <tbody>
                    {draft.sickTiers.map((t, i) => (
                        <tr key={i}>
                            <td><input type="number" min={0} step={1} value={Number.isNaN(t.minMonths) ? '' : t.minMonths} disabled={i === 0} onChange={e => setSick(i, { minMonths: numVal(e.target.value) })} style={smallInput} /></td>
                            <td><input type="number" min={0} step={0.5} value={Number.isNaN(t.fullPayDays) ? '' : t.fullPayDays} onChange={e => setSick(i, { fullPayDays: numVal(e.target.value) })} style={smallInput} /></td>
                            <td><input type="number" min={0} step={0.5} value={Number.isNaN(t.halfPayDays) ? '' : t.halfPayDays} onChange={e => setSick(i, { halfPayDays: numVal(e.target.value) })} style={smallInput} /></td>
                            <td>{i > 0 && <button type="button" onClick={() => onChange({ ...draft, sickTiers: draft.sickTiers.filter((_, j) => j !== i) })} style={buttonStyle('ghost')} title="Remove tier"><Trash2 size={14} /></button>}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <button
                type="button"
                onClick={() => {
                    const last = draft.sickTiers[draft.sickTiers.length - 1];
                    onChange({ ...draft, sickTiers: [...draft.sickTiers, { minMonths: (last?.minMonths || 0) + 12, fullPayDays: last?.fullPayDays || 0, halfPayDays: last?.halfPayDays || 0 }] });
                }}
                style={{ ...buttonStyle('ghost'), marginTop: '0.25rem' }}
            >
                <Plus size={14} /> Add tier
            </button>
        </>
    );
};

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const MAX_RANGE_DAYS = 31;

const nextDay = (iso: string) => {
    const d = parseIsoLocal(iso);
    d.setDate(d.getDate() + 1);
    return toIsoDate(d);
};

/** Every date from `from` to `to`, inclusive. */
const datesBetween = (from: string, to: string): string[] => {
    const out: string[] = [];
    for (let d = from; d <= to && out.length <= MAX_RANGE_DAYS; d = nextDay(d)) out.push(d);
    return out;
};

/** Consecutive dates with the same name shown as one holiday (e.g. a three-day Eid). */
interface HolidayGroup { from: string; to: string; name: string; dates: string[] }

const groupHolidays = (holidays: PublicHoliday[]): HolidayGroup[] => {
    const groups: HolidayGroup[] = [];
    for (const h of [...holidays].sort((a, b) => a.date.localeCompare(b.date))) {
        const last = groups[groups.length - 1];
        if (last && last.name === h.name && nextDay(last.to) === h.date) {
            last.to = h.date;
            last.dates.push(h.date);
        } else {
            groups.push({ from: h.date, to: h.date, name: h.name, dates: [h.date] });
        }
    }
    return groups;
};

const rangeLabel = (from: string, to: string) =>
    from === to ? formatShortDate(from) : formatEntryDates({ startDate: from, endDate: to });

/** Public holidays for the selected year. Working days that are holidays don't count towards time off. */
const HolidaysCard: React.FC<{
    ctx: TimeOffCtx;
    saving: boolean;
    save: (holidays: PublicHoliday[], done: () => void) => void;
}> = ({ ctx, saving, save }) => {
    const { data, year, canEdit, workDays, holidaySet } = ctx;
    const all = data.settings.publicHolidays;
    const groups = useMemo(() => groupHolidays(all.filter(h => h.date.startsWith(`${year}-`))), [all, year]);
    const [adding, setAdding] = useState<{ from: string; to: string; name: string } | null>(null);
    const [confirmFrom, setConfirmFrom] = useState<string | null>(null);

    const addDates = adding && adding.from ? datesBetween(adding.from, adding.to && adding.to >= adding.from ? adding.to : adding.from) : [];
    const addError = !adding ? null
        : adding.to && adding.from && adding.to < adding.from ? 'The end date is before the start date.'
            : addDates.length > MAX_RANGE_DAYS ? `A holiday can span at most ${MAX_RANGE_DAYS} days.`
                : null;
    const replacing = addDates.filter(d => all.some(h => h.date === d)).length;
    const canAdd = !!adding && !!adding.from && !!adding.name.trim() && !addError && !saving;

    const add = () => {
        if (!adding || !canAdd) return;
        const dates = new Set(addDates);
        save([...all.filter(h => !dates.has(h.date)), ...addDates.map(date => ({ date, name: adding.name.trim() }))], () => setAdding(null));
    };

    const remove = (g: HolidayGroup) => {
        const dates = new Set(g.dates);
        save(all.filter(h => !dates.has(h.date)), () => setConfirmFrom(null));
    };

    // Entries recorded before a holiday was added still count it. List the ones whose range
    // contains a holiday on a working day and whose day count differs from a fresh count.
    const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
    const [updating, setUpdating] = useState(false);
    const [updateError, setUpdateError] = useState<string | null>(null);
    const stale = useMemo(() => data.entries
        .filter(e => e.year === year && e.startDate && e.endDate && !ctx.isClosed(e.year))
        .filter(e => all.some(h => h.date >= e.startDate! && h.date <= e.endDate! && workDays.includes(parseIsoLocal(h.date).getDay())))
        .map(e => ({ entry: e, recount: workDaysBetween(e.startDate!, e.endDate!, workDays, holidaySet) }))
        .filter(x => x.recount !== x.entry.days)
        .sort((a, b) => a.entry.member.localeCompare(b.entry.member) || a.entry.startDate!.localeCompare(b.entry.startDate!)),
    [data.entries, year, all, workDays, holidaySet, ctx]);
    // An entry that falls only on holidays would become 0 days, which isn't allowed: it should be deleted instead.
    const selected = stale.filter(x => x.recount > 0 && !unchecked.has(x.entry.id));

    const updateEntries = async () => {
        setUpdating(true);
        setUpdateError(null);
        try {
            for (const { entry: e, recount } of selected) {
                await timeOffApi.updateEntry(e.id, {
                    member: e.member, year: e.year, type: e.type, startDate: e.startDate, endDate: e.endDate,
                    days: recount, note: e.note, medicalReport: e.medicalReport, medicalReportRef: e.medicalReportRef,
                });
            }
            setUnchecked(new Set());
            await ctx.reload();
        } catch (e) {
            setUpdateError(errorMessage(e));
            await ctx.reload();
        } finally {
            setUpdating(false);
        }
    };

    return (
        <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)', marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <CalendarOff size={16} color="#6366f1" />
                <h4 style={{ margin: 0 }}>Public holidays {year}</h4>
                {canEdit && !adding && (
                    <button type="button" onClick={() => setAdding({ from: '', to: '', name: '' })} style={{ ...buttonStyle('secondary'), marginLeft: 'auto' }}>
                        <Plus size={14} /> Add holiday
                    </button>
                )}
            </div>
            <p style={{ ...mutedText, fontSize: '0.8rem', marginTop: 0 }}>
                Holidays on a working day don't count towards time off: they are left out of an entry's day count when it is saved.
                Use a date range for holidays that last several days. Religious holidays move each year, so enter each year's dates as announced.
            </p>
            {adding && (
                <div style={{ marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                        <label style={labelStyle}>
                            From
                            <input type="date" value={adding.from} min={`${year}-01-01`} max={`${year}-12-31`} onChange={e => setAdding({ ...adding, from: e.target.value })} style={{ ...inputStyle, width: 160 }} autoFocus />
                        </label>
                        <label style={labelStyle}>
                            <span>To <span style={{ fontWeight: 400 }}>(optional)</span></span>
                            <input type="date" value={adding.to} min={adding.from || `${year}-01-01`} onChange={e => setAdding({ ...adding, to: e.target.value })} style={{ ...inputStyle, width: 160 }} />
                        </label>
                        <label style={{ ...labelStyle, flex: 1, minWidth: 200 }}>
                            Name
                            <input value={adding.name} placeholder="e.g. Eid al-Fitr" onChange={e => setAdding({ ...adding, name: e.target.value })} style={inputStyle} />
                        </label>
                        <button type="button" disabled={!canAdd} onClick={add} style={buttonStyle('primary', !canAdd)}>
                            {replacing > 0 ? 'Replace' : 'Add'}
                        </button>
                        <button type="button" onClick={() => setAdding(null)} style={buttonStyle('ghost')}>Cancel</button>
                    </div>
                    {addDates.length > 0 && !addError && (
                        <div style={{ ...mutedText, fontSize: '0.78rem', marginTop: '0.4rem' }}>
                            {addDates.length} day{addDates.length === 1 ? '' : 's'}, {workDaysBetween(addDates[0], addDates[addDates.length - 1], workDays)} of them working days.
                            {replacing > 0 && <> Replaces {replacing} existing holiday date{replacing === 1 ? '' : 's'}.</>}
                        </div>
                    )}
                    <ErrorText>{addError}</ErrorText>
                </div>
            )}
            {groups.length === 0 ? (
                <div style={{ ...mutedText, fontSize: '0.85rem' }}>No public holidays entered for {year}.</div>
            ) : (
                <table>
                    <thead><tr><th>Dates</th><th>Days</th><th>Holiday</th>{canEdit && <th></th>}</tr></thead>
                    <tbody>
                        {groups.map(g => {
                            const work = workDaysBetween(g.from, g.to, workDays);
                            return (
                                <tr key={g.from}>
                                    <td style={{ whiteSpace: 'nowrap' }}>{rangeLabel(g.from, g.to)}</td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                        {g.dates.length === 1
                                            ? WEEKDAY.format(parseIsoLocal(g.from))
                                            : `${WEEKDAY.format(parseIsoLocal(g.from))} – ${WEEKDAY.format(parseIsoLocal(g.to))}`}
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                            {' · '}{work === 0 ? 'not a working day' : `${work} working day${work === 1 ? '' : 's'}`}
                                        </span>
                                    </td>
                                    <td>{g.name}</td>
                                    {canEdit && (
                                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                            {confirmFrom === g.from ? (
                                                <>
                                                    <button type="button" disabled={saving} onClick={() => remove(g)} style={buttonStyle('danger', saving)}>Remove</button>
                                                    <button type="button" onClick={() => setConfirmFrom(null)} style={buttonStyle('ghost')}>Cancel</button>
                                                </>
                                            ) : (
                                                <button type="button" onClick={() => setConfirmFrom(g.from)} style={buttonStyle('ghost')} title="Remove holiday"><Trash2 size={14} /></button>
                                            )}
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}

            {canEdit && stale.length > 0 && (
                <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', border: '1px solid rgba(245,158,11,0.4)', borderRadius: '8px', background: 'rgba(245,158,11,0.06)' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginBottom: '0.5rem' }}>
                        {stale.length === 1 ? `1 entry in ${year} covers a holiday but its` : `${stale.length} entries in ${year} cover a holiday but their`} day
                        count doesn't match. Untick any you adjusted by hand on purpose (e.g. half days), then update the rest.
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem' }}>
                        {stale.map(({ entry, recount }) => (
                            <label key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    disabled={recount === 0}
                                    checked={recount > 0 && !unchecked.has(entry.id)}
                                    onChange={() => setUnchecked(prev => {
                                        const next = new Set(prev);
                                        if (next.has(entry.id)) next.delete(entry.id);
                                        else next.add(entry.id);
                                        return next;
                                    })}
                                />
                                <strong>{entry.member}</strong>
                                <span style={{ color: 'var(--text-muted)' }}>{entry.type} · {formatEntryDates(entry)}</span>
                                {recount === 0
                                    ? <span style={{ color: 'var(--text-muted)' }}>falls only on holidays — delete it under Time Off</span>
                                    : <span>{num(entry.days)} → <strong>{num(recount)}</strong> day{recount === 1 ? '' : 's'}</span>}
                            </label>
                        ))}
                    </div>
                    {stale.some(x => x.recount > 0) && <button
                        type="button"
                        onClick={updateEntries}
                        disabled={updating || selected.length === 0}
                        style={{ ...buttonStyle('primary', updating || selected.length === 0), marginTop: '0.75rem' }}
                    >
                        {updating ? 'Updating…' : `Update ${selected.length} entr${selected.length === 1 ? 'y' : 'ies'}`}
                    </button>}
                    <ErrorText>{updateError}</ErrorText>
                </div>
            )}
        </div>
    );
};

const RulesPanel: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data, canEdit } = ctx;
    const [draft, setDraft] = useState<LeaveRules | null>(null);
    const [capDraft, setCapDraft] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const countFor = (p: Policy) => data.members.filter(m => m.policy === p).length;

    const saveSettings = async (patch: Parameters<typeof timeOffApi.updateSettings>[0], done: () => void) => {
        setSaving(true);
        setError(null);
        try {
            await timeOffApi.updateSettings(patch);
            done();
            await ctx.reload();
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setSaving(false);
        }
    };

    const card = (policy: Policy, body: React.ReactNode, actions?: React.ReactNode) => (
        <div style={{ flex: '1 1 420px', border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <h4 style={{ margin: 0 }}>{POLICY_LABELS[policy]}</h4>
                <Pill color={policy === 'custom' ? '#0ea5e9' : '#10b981'}>{countFor(policy)} member{countFor(policy) === 1 ? '' : 's'}</Pill>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: '0.5rem' }}>{actions}</span>
            </div>
            {body}
        </div>
    );

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                <Scale size={18} color="#6366f1" />
                <p style={{ ...mutedText, margin: 0 }}>
                    Each member follows one rule set, chosen under Members. Lebanese Labour Law is fixed; Custom is editable and every change is logged.
                    Rule changes only affect years that are still open — closed years keep their frozen balances.
                </p>
            </div>

            <ErrorText>{error}</ErrorText>

            <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', marginTop: '1rem' }}>
                {card('lebanese', (
                    <>
                        <RulesTables rules={data.lebaneseRules} />
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>
                            Annual leave: the first years of service earn 15 days, prorated from the start date in the joining year. Sick leave: pay coverage per Article 40.
                        </div>
                    </>
                ))}
                {card(
                    'custom',
                    draft ? <RulesEditor draft={draft} onChange={setDraft} /> : <RulesTables rules={data.settings.customRules} />,
                    !canEdit ? undefined : draft ? (
                        <>
                            <button type="button" onClick={() => setDraft(structuredClone(data.lebaneseRules))} style={buttonStyle('ghost')} title="Start again from the Lebanese Labour Law values">
                                <RotateCcw size={14} /> Copy Lebanese
                            </button>
                            <button type="button" disabled={saving} onClick={() => saveSettings({ customRules: draft }, () => setDraft(null))} style={buttonStyle('primary', saving)}>
                                {saving ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" onClick={() => { setDraft(null); setError(null); }} style={buttonStyle('ghost')}>Cancel</button>
                        </>
                    ) : (
                        <button type="button" onClick={() => setDraft(structuredClone(data.settings.customRules))} style={buttonStyle('secondary')}>
                            <Pencil size={14} /> Edit
                        </button>
                    ),
                )}
            </div>

            <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)', marginTop: '1.25rem' }}>
                <h4 style={{ margin: '0 0 0.75rem' }}>Applies to both rule sets</h4>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                    <span style={{ fontSize: '0.875rem' }}>Carry-over cap:</span>
                    {capDraft === null ? (
                        <>
                            <strong>{num(data.settings.carryoverCap)} day{data.settings.carryoverCap === 1 ? '' : 's'}</strong>
                            {canEdit && <button type="button" onClick={() => setCapDraft(String(data.settings.carryoverCap))} style={buttonStyle('ghost')} title="Change cap"><Pencil size={14} /></button>}
                        </>
                    ) : (
                        <>
                            <input type="number" min={0} step={0.5} value={capDraft} onChange={e => setCapDraft(e.target.value)} style={smallInput} autoFocus />
                            <button type="button" disabled={saving} onClick={() => saveSettings({ carryoverCap: Number(capDraft) }, () => setCapDraft(null))} style={buttonStyle('primary', saving)}>Save</button>
                            <button type="button" onClick={() => setCapDraft(null)} style={buttonStyle('ghost')}>Cancel</button>
                        </>
                    )}
                </div>
                <ul style={{ ...mutedText, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <li><strong>Proration:</strong> each day employed in the year earns (tier days ÷ days in year). Joiners start earning on their start date; a tier change takes effect on the work anniversary. Rounded to the nearest half day.</li>
                    <li><strong>Deducted:</strong> only "{ANNUAL_LEAVE_TYPE}" counts against the annual balance, including days booked without exact dates.</li>
                    <li><strong>Carry-over:</strong> unused days carry into next year up to the cap; a negative balance carries in full. An exception (with a reason) on the Annual Leave view replaces this for one member and year.</li>
                    <li><strong>Sick leave:</strong> counted in working days, per calendar year. Each sick leave uses the tier for the service on its first day; full pay is used first, then half pay, then unpaid. Every sick leave needs a medical report.</li>
                    <li><strong>Leavers:</strong> entitlement stops on the leaving date; the balance left that year is what is settled (or owed back) on leaving.</li>
                    <li><strong>Closing a year:</strong> freezes everyone's balances for that year and locks its entries, so later rule changes don't rewrite history. Years are closed in order.</li>
                </ul>
            </div>

            <HolidaysCard ctx={ctx} saving={saving} save={(publicHolidays, done) => saveSettings({ publicHolidays }, () => { done(); ctx.onHolidaysChanged?.(); })} />
        </div>
    );
};

export default RulesPanel;
