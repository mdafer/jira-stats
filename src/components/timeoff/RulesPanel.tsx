import React, { useMemo, useState } from 'react';
import { Scale, Pencil, Plus, Trash2, RotateCcw, CalendarOff, CalendarDays, Copy, Repeat } from 'lucide-react';
import { timeOffApi, type LeaveRules, type Policy, type PublicHoliday, type TimeOffEntry } from '../../services/timeOffService';
import { ANNUAL_LEAVE_TYPE, POLICY_LABELS, annualTierLabel, daysAsMonths, sickTierLabel } from '../../utils/leavePolicy';
import type { TimeOffCtx } from './context';
import { ErrorText, Pill } from './ui';
import { buttonStyle, errorMessage, formatShortDate, inputStyle, labelStyle, mutedText, num } from './styles';
import { formatEntryDates, groupHolidays, holidayImportCandidates, parseIsoLocal, toIsoDate, workDaysBetween, type HolidayDay, type HolidayGroup } from '../../utils/timeOffUtils';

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

const rangeLabel = (from: string, to: string) =>
    from === to ? formatShortDate(from) : formatEntryDates({ startDate: from, endDate: to });

interface Recount { entry: TimeOffEntry; recount: number }

/**
 * Entries whose saved day count no longer matches a fresh count, after the holidays or the weekend
 * changed. Ticked ones are updated to the fresh count; one that would become 0 days must be deleted instead.
 */
const RecountList: React.FC<{ ctx: TimeOffCtx; items: Recount[]; intro: React.ReactNode; zeroText: string }> = ({ ctx, items, intro, zeroText }) => {
    const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
    const [updating, setUpdating] = useState(false);
    const [updateError, setUpdateError] = useState<string | null>(null);
    const selected = items.filter(x => x.recount > 0 && !unchecked.has(x.entry.id));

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
        <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', border: '1px solid rgba(245,158,11,0.4)', borderRadius: '8px', background: 'rgba(245,158,11,0.06)' }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginBottom: '0.5rem' }}>
                {intro} Untick any you adjusted by hand on purpose (e.g. half days), then update the rest.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem' }}>
                {items.map(({ entry, recount }) => (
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
                            ? <span style={{ color: 'var(--text-muted)' }}>{zeroText}</span>
                            : <span>{num(entry.days)} → <strong>{num(recount)}</strong> day{recount === 1 ? '' : 's'}</span>}
                    </label>
                ))}
            </div>
            {items.some(x => x.recount > 0) && <button
                type="button"
                onClick={updateEntries}
                disabled={updating || selected.length === 0}
                style={{ ...buttonStyle('primary', updating || selected.length === 0), marginTop: '0.75rem' }}
            >
                {updating ? 'Updating…' : `Update ${selected.length} entr${selected.length === 1 ? 'y' : 'ies'}`}
            </button>}
            <ErrorText>{updateError}</ErrorText>
        </div>
    );
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Day numbers (0 = Sunday) in the order shown, Monday first. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const weekendOf = (workDays: number[]) => WEEK_ORDER.filter(d => !workDays.includes(d));
const dayNames = (days: number[]) => days.length ? days.map(d => DAY_NAMES[d]).join(', ') : 'none';

/**
 * The weekend: the days the work week leaves out. Shared with Settings → Work Schedule; only an admin
 * can change it. Saved entries keep their day counts, so the ones counted with the old weekend are
 * listed for updating.
 */
const WeekendCard: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data, workDays, holidaySet, updateWorkDays } = ctx;
    const weekend = weekendOf(workDays);
    const [draft, setDraft] = useState<number[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // The work week before the first change made here, to find the entries counted with it.
    const [before, setBefore] = useState<number[] | null>(null);

    const affected = useMemo(() => !before ? [] : data.entries
        .filter(e => e.startDate && e.endDate && !ctx.isClosed(e.year))
        .map(e => ({
            entry: e,
            old: workDaysBetween(e.startDate!, e.endDate!, before, holidaySet),
            recount: workDaysBetween(e.startDate!, e.endDate!, workDays, holidaySet),
        }))
        // Only entries that still have the count the old weekend gave: others were set by hand.
        .filter(x => x.old === x.entry.days && x.recount !== x.entry.days)
        .sort((a, b) => a.entry.member.localeCompare(b.entry.member) || a.entry.startDate!.localeCompare(b.entry.startDate!)),
    [before, data.entries, workDays, holidaySet, ctx]);

    const toggle = (d: number) => setDraft(prev => prev && (prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]));
    const draftWork = draft ? [0, 1, 2, 3, 4, 5, 6].filter(d => !draft.includes(d)) : workDays;
    const unchanged = !!draft && draftWork.join() === [...workDays].sort().join();

    const save = async () => {
        if (!draft || !updateWorkDays) return;
        if (draftWork.length === 0) return setError('Leave at least one working day.');
        setSaving(true);
        setError(null);
        const previous = workDays;
        const failed = await updateWorkDays(draftWork);
        setSaving(false);
        if (failed) return setError(failed);
        setBefore(b => b ?? previous);
        setDraft(null);
        await ctx.reload(); // the change log records the new work week
    };

    return (
        <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)', marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <CalendarDays size={16} color="#6366f1" />
                <h4 style={{ margin: 0 }}>Weekend</h4>
                {updateWorkDays && !draft && (
                    <button type="button" onClick={() => { setDraft(weekend); setError(null); }} style={{ ...buttonStyle('secondary'), marginLeft: 'auto' }}>
                        <Pencil size={14} /> Change
                    </button>
                )}
            </div>
            <p style={{ ...mutedText, fontSize: '0.8rem', margin: '0 0 0.75rem' }}>
                Weekend days are not working days: they don't count towards time off, and the Jira views leave them out of
                working-day figures. Applies to everyone (also under Settings → Work Schedule).
                {!updateWorkDays && ' Only an admin can change it.'}
            </p>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {WEEK_ORDER.map(d => {
                    const off = (draft ?? weekend).includes(d);
                    return (
                        <button
                            key={d}
                            type="button"
                            disabled={!draft}
                            onClick={() => toggle(d)}
                            aria-pressed={off}
                            title={draft ? (off ? 'Weekend: click to make it a working day' : 'Working day: click to make it a weekend day') : undefined}
                            style={{
                                padding: '0.35rem 0.7rem',
                                borderRadius: '8px',
                                fontSize: '0.8rem',
                                cursor: draft ? 'pointer' : 'default',
                                border: `1px solid ${off ? 'var(--primary)' : 'var(--border)'}`,
                                background: off ? 'rgba(99, 102, 241, 0.2)' : 'transparent',
                                color: off ? 'var(--primary)' : 'var(--text-muted)',
                            }}
                        >
                            {DAY_NAMES[d]}
                        </button>
                    );
                })}
                {draft && (
                    <>
                        <button type="button" disabled={saving || unchanged} onClick={save} style={{ ...buttonStyle('primary', saving || unchanged), marginLeft: '0.5rem' }}>
                            {saving ? 'Saving…' : 'Save'}
                        </button>
                        <button type="button" onClick={() => { setDraft(null); setError(null); }} style={buttonStyle('ghost')}>Cancel</button>
                    </>
                )}
            </div>
            {draft && (
                <div style={{ ...mutedText, fontSize: '0.78rem', marginTop: '0.5rem' }}>
                    Highlighted days are the weekend. Working days: {dayNames(WEEK_ORDER.filter(d => draftWork.includes(d)))}.
                    Saved entries keep their day counts; any counted with the old weekend are listed here afterwards.
                </div>
            )}
            <ErrorText>{error}</ErrorText>
            {affected.length > 0 && (
                <RecountList
                    ctx={ctx}
                    items={affected}
                    intro={`${affected.length === 1 ? '1 entry was' : `${affected.length} entries were`} counted with the old weekend (${dayNames(weekendOf(before!))}).`}
                    zeroText="has no working days now — delete it under Time Off"
                />
            )}
        </div>
    );
};

/**
 * Ends recurring holidays that `matches` picks from `year` on: one that started earlier stops the year
 * before; one starting in or after `year` is removed. Earlier years keep their holidays.
 */
const stopRecurringFrom = (stored: PublicHoliday[], matches: (h: PublicHoliday) => boolean, year: number): PublicHoliday[] =>
    stored.flatMap(h => {
        if (!h.recurring || !matches(h) || (h.untilYear !== undefined && h.untilYear < year)) return [h];
        return Number(h.date.slice(0, 4)) >= year ? [] : [{ ...h, untilYear: year - 1 }];
    });

/** Puts a holiday on `dates`: recurring from their year on, or one-time. What was on those dates gives way. */
const placeHoliday = (stored: PublicHoliday[], dates: string[], name: string, recurring: boolean, year: number): PublicHoliday[] => {
    const onDates = new Set(dates);
    const monthDays = new Set(dates.map(d => d.slice(5)));
    let next = stored.filter(h => h.recurring || !onDates.has(h.date));
    if (recurring) next = stopRecurringFrom(next, h => monthDays.has(h.date.slice(5)), year);
    return [...next, ...dates.map(date => (recurring ? { date, name, recurring: true } : { date, name }))];
};

const repeatsLabel = (g: HolidayGroup<HolidayDay>) => {
    const src = g.items[0].source;
    if (!g.items[0].recurring) return <span style={{ color: 'var(--text-muted)' }}>This year only</span>;
    return (
        <>
            Every year
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {' · '}since {src.date.slice(0, 4)}{src.untilYear ? `, until ${src.untilYear}` : ''}
            </span>
        </>
    );
};

const checkboxRow: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', cursor: 'pointer' };

/** Copy one-time holidays from other years onto the same dates in this year, several at once. */
const HolidayImport: React.FC<{
    ctx: TimeOffCtx;
    saving: boolean;
    onImport: (next: PublicHoliday[]) => void;
    onCancel: () => void;
}> = ({ ctx, saving, onImport, onCancel }) => {
    const { year } = ctx;
    const stored = ctx.data.settings.publicHolidays;
    const candidates = useMemo(() => holidayImportCandidates(stored, year), [stored, year]);
    const sourceYears = useMemo(() => [...new Set(candidates.flatMap(c => c.sourceYears))].sort((a, b) => b - a), [candidates]);
    const [fromYear, setFromYear] = useState<number | 'all'>('all');
    // Fixed-date holidays are ticked to start with; ones whose date moves are left for the user to check.
    const [selected, setSelected] = useState<Set<string>>(() =>
        new Set(candidates.filter(c => !c.present && !c.moves && c.replaces.length === 0).map(c => c.key)));
    // Entered on the same date in two or more years: most likely a fixed-date holiday, so offer it as recurring.
    const [recurring, setRecurring] = useState<Set<string>>(() =>
        new Set(candidates.filter(c => !c.moves && c.sourceYears.length > 1).map(c => c.key)));

    const visible = candidates.filter(c => fromYear === 'all' || c.sourceYears.includes(fromYear));
    const selectable = visible.filter(c => !c.present);
    const chosen = candidates.filter(c => selected.has(c.key) && !c.present);
    const allTicked = selectable.length > 0 && selectable.every(c => selected.has(c.key));
    const toggleIn = (set: Set<string>, key: string) => {
        const next = new Set(set);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
    };

    const runImport = () => {
        let next = [...stored];
        for (const c of chosen) next = placeHoliday(next, c.dates, c.name, recurring.has(c.key), year);
        onImport(next);
    };

    return (
        <div style={{ marginBottom: '0.75rem', padding: '0.75rem 1rem', border: '1px solid var(--border)', borderRadius: '8px', background: 'rgba(15,23,42,0.35)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem' }}>Import into {year}</strong>
                {sourceYears.length > 1 && (
                    <label style={{ ...checkboxRow, color: 'var(--text-muted)' }}>
                        From
                        <select value={fromYear} onChange={e => setFromYear(e.target.value === 'all' ? 'all' : Number(e.target.value))} style={{ ...inputStyle, width: 'auto', padding: '0.3rem 0.5rem' }}>
                            <option value="all">all years</option>
                            {sourceYears.map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                    </label>
                )}
            </div>
            <p style={{ ...mutedText, fontSize: '0.78rem', margin: '0.4rem 0 0.6rem' }}>
                One-time holidays from other years, on the same day in {year}. Recurring holidays already apply every year.
                Holidays whose date moves (like Eid) aren't ticked: check their {year} dates first. Tick "Every year" to make one recurring from {year}.
            </p>
            {candidates.length === 0 ? (
                <div style={{ ...mutedText, fontSize: '0.85rem' }}>There are no one-time holidays in other years to import.</div>
            ) : (
                <table>
                    <thead>
                        <tr>
                            <th style={{ width: 28 }}>
                                <input
                                    type="checkbox"
                                    aria-label="Select all"
                                    checked={allTicked}
                                    disabled={selectable.length === 0}
                                    onChange={() => setSelected(prev => {
                                        const next = new Set(prev);
                                        for (const c of selectable) {
                                            if (allTicked) next.delete(c.key);
                                            else next.add(c.key);
                                        }
                                        return next;
                                    })}
                                />
                            </th>
                            <th>Holiday</th><th>Dates in {year}</th><th>Entered for</th><th>Every year</th><th></th>
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map(c => (
                            <tr key={c.key} style={{ opacity: c.present ? 0.55 : 1 }}>
                                <td>
                                    <input type="checkbox" aria-label={`Import ${c.name}`} disabled={c.present} checked={!c.present && selected.has(c.key)} onChange={() => setSelected(prev => toggleIn(prev, c.key))} />
                                </td>
                                <td>{c.name}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                    {rangeLabel(c.dates[0], c.dates[c.dates.length - 1])}
                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                        {' · '}{c.dates.length === 1
                                            ? WEEKDAY.format(parseIsoLocal(c.dates[0]))
                                            : `${WEEKDAY.format(parseIsoLocal(c.dates[0]))} – ${WEEKDAY.format(parseIsoLocal(c.dates[c.dates.length - 1]))}`}
                                    </span>
                                </td>
                                <td style={{ color: 'var(--text-muted)' }}>{c.sourceYears.join(', ')}</td>
                                <td>
                                    <input type="checkbox" aria-label={`${c.name} every year`} disabled={c.present} checked={recurring.has(c.key)} onChange={() => setRecurring(prev => toggleIn(prev, c.key))} />
                                </td>
                                <td style={{ fontSize: '0.78rem' }}>
                                    {c.present ? <span style={{ color: 'var(--text-muted)' }}>Already in {year}</span> : (
                                        <>
                                            {c.moves && <span style={{ color: 'var(--warning)' }}>Date moves between years — check it</span>}
                                            {c.replaces.length > 0 && (
                                                <span style={{ color: 'var(--warning)' }}>
                                                    {c.moves ? '; r' : 'R'}eplaces {[...new Set(c.replaces.map(r => r.name))].join(', ')} in {year}
                                                </span>
                                            )}
                                        </>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                <button type="button" disabled={saving || chosen.length === 0} onClick={runImport} style={buttonStyle('primary', saving || chosen.length === 0)}>
                    {saving ? 'Importing…' : `Import ${chosen.length} holiday${chosen.length === 1 ? '' : 's'}`}
                </button>
                <button type="button" onClick={onCancel} style={buttonStyle('ghost')}>Cancel</button>
            </div>
        </div>
    );
};

/** Public holidays for the selected year. Working days that are holidays don't count towards time off. */
const HolidaysCard: React.FC<{
    ctx: TimeOffCtx;
    saving: boolean;
    save: (holidays: PublicHoliday[], done: () => void) => void;
}> = ({ ctx, saving, save }) => {
    const { data, year, canEdit, workDays, holidaySet } = ctx;
    const stored = data.settings.publicHolidays;
    const groups = useMemo(() => groupHolidays(ctx.holidays.filter(h => h.date.startsWith(`${year}-`))), [ctx.holidays, year]);
    const [adding, setAdding] = useState<{ from: string; to: string; name: string; recurring: boolean } | null>(null);
    const [importing, setImporting] = useState(false);
    const [confirmFrom, setConfirmFrom] = useState<string | null>(null);

    const addDates = adding && adding.from ? datesBetween(adding.from, adding.to && adding.to >= adding.from ? adding.to : adding.from) : [];
    const addError = !adding ? null
        : adding.to && adding.from && adding.to < adding.from ? 'The end date is before the start date.'
            : addDates.length > MAX_RANGE_DAYS ? `A holiday can span at most ${MAX_RANGE_DAYS} days.`
                : null;
    const replacing = addDates.filter(d => holidaySet.has(d)).length;
    const canAdd = !!adding && !!adding.from && !!adding.name.trim() && !addError && !saving;

    const add = () => {
        if (!adding || !canAdd) return;
        save(placeHoliday(stored, addDates, adding.name.trim(), adding.recurring, year), () => setAdding(null));
    };

    const sourcesOf = (g: HolidayGroup<HolidayDay>) => new Set(g.items.map(i => i.source));
    /** A one-time holiday is deleted; a recurring one stops from this year on, or is deleted from every year. */
    const remove = (g: HolidayGroup<HolidayDay>, everyYear = false) => {
        const sources = sourcesOf(g);
        const next = g.items[0].recurring && !everyYear
            ? stopRecurringFrom(stored, h => sources.has(h), year)
            : stored.filter(h => !sources.has(h));
        save(next, () => setConfirmFrom(null));
    };
    /** Turns a one-time holiday into a recurring one from this year; later one-time copies of it are dropped. */
    const makeRecurring = (g: HolidayGroup<HolidayDay>) => {
        const sources = sourcesOf(g);
        const monthDays = new Set(g.dates.map(d => d.slice(5)));
        const laterCopies = (h: PublicHoliday) => !h.recurring && h.name === g.name && monthDays.has(h.date.slice(5)) && h.date > `${year}-12-31`;
        save(placeHoliday(stored.filter(h => !sources.has(h) && !laterCopies(h)), g.dates, g.name, true, year), () => undefined);
    };

    // Entries recorded before a holiday was added still count it. List the ones whose range
    // contains a holiday on a working day and whose day count differs from a fresh count.
    const stale = useMemo(() => data.entries
        .filter(e => e.year === year && e.startDate && e.endDate && !ctx.isClosed(e.year))
        .filter(e => ctx.holidays.some(h => h.date >= e.startDate! && h.date <= e.endDate! && workDays.includes(parseIsoLocal(h.date).getDay())))
        .map(e => ({ entry: e, recount: workDaysBetween(e.startDate!, e.endDate!, workDays, holidaySet) }))
        .filter(x => x.recount !== x.entry.days)
        .sort((a, b) => a.entry.member.localeCompare(b.entry.member) || a.entry.startDate!.localeCompare(b.entry.startDate!)),
    [data.entries, year, ctx, workDays, holidaySet]);

    return (
        <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)', marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <CalendarOff size={16} color="#6366f1" />
                <h4 style={{ margin: 0 }}>Public holidays {year}</h4>
                {canEdit && !adding && !importing && (
                    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: '0.5rem' }}>
                        <button type="button" onClick={() => setImporting(true)} style={buttonStyle('secondary')}>
                            <Copy size={14} /> Import from other years
                        </button>
                        <button type="button" onClick={() => setAdding({ from: '', to: '', name: '', recurring: false })} style={buttonStyle('secondary')}>
                            <Plus size={14} /> Add holiday
                        </button>
                    </span>
                )}
            </div>
            <p style={{ ...mutedText, fontSize: '0.8rem', marginTop: 0 }}>
                Holidays on a working day don't count towards time off: they are left out of an entry's day count when it is saved.
                A recurring holiday falls on the same day every year (e.g. New Year); a one-time holiday applies to one year only, for
                holidays that move (e.g. Eid, entered each year as announced). A one-time holiday on a recurring one's date replaces it that year.
            </p>
            {importing && (
                <HolidayImport
                    ctx={ctx}
                    saving={saving}
                    onImport={next => save(next, () => setImporting(false))}
                    onCancel={() => setImporting(false)}
                />
            )}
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
                        <label style={{ ...checkboxRow, paddingBottom: '0.6rem' }} title="For holidays on the same date every year, like New Year">
                            <input type="checkbox" checked={adding.recurring} onChange={e => setAdding({ ...adding, recurring: e.target.checked })} />
                            Every year
                        </label>
                        <button type="button" disabled={!canAdd} onClick={add} style={buttonStyle('primary', !canAdd)}>
                            {replacing > 0 ? 'Replace' : 'Add'}
                        </button>
                        <button type="button" onClick={() => setAdding(null)} style={buttonStyle('ghost')}>Cancel</button>
                    </div>
                    {addDates.length > 0 && !addError && (
                        <div style={{ ...mutedText, fontSize: '0.78rem', marginTop: '0.4rem' }}>
                            {addDates.length} day{addDates.length === 1 ? '' : 's'}, {workDaysBetween(addDates[0], addDates[addDates.length - 1], workDays)} of them working days in {year}.
                            {adding.recurring ? ` Repeats on the same day every year from ${year}.` : ` ${year} only.`}
                            {replacing > 0 && <> Replaces {replacing} existing holiday date{replacing === 1 ? '' : 's'}{adding.recurring ? ` from ${year} on` : ''}.</>}
                        </div>
                    )}
                    <ErrorText>{addError}</ErrorText>
                </div>
            )}
            {groups.length === 0 ? (
                <div style={{ ...mutedText, fontSize: '0.85rem' }}>No public holidays entered for {year}.</div>
            ) : (
                <table>
                    <thead><tr><th>Dates</th><th>Days</th><th>Holiday</th><th>Repeats</th>{canEdit && <th></th>}</tr></thead>
                    <tbody>
                        {groups.map(g => {
                            const work = workDaysBetween(g.from, g.to, workDays);
                            const recurring = g.items[0].recurring;
                            const startedEarlier = recurring && Number(g.items[0].source.date.slice(0, 4)) < year;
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
                                    <td style={{ whiteSpace: 'nowrap' }}>{repeatsLabel(g)}</td>
                                    {canEdit && (
                                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                            {confirmFrom === g.from ? (
                                                <>
                                                    {startedEarlier ? (
                                                        <>
                                                            <button type="button" disabled={saving} onClick={() => remove(g)} style={buttonStyle('danger', saving)} title={`Earlier years keep ${g.name}`}>From {year} on</button>
                                                            <button type="button" disabled={saving} onClick={() => remove(g, true)} style={buttonStyle('danger', saving)}>All years</button>
                                                        </>
                                                    ) : (
                                                        <button type="button" disabled={saving} onClick={() => remove(g)} style={buttonStyle('danger', saving)}>Remove</button>
                                                    )}
                                                    <button type="button" onClick={() => setConfirmFrom(null)} style={buttonStyle('ghost')}>Cancel</button>
                                                </>
                                            ) : (
                                                <>
                                                    {!recurring && (
                                                        <button type="button" disabled={saving} onClick={() => makeRecurring(g)} style={buttonStyle('ghost', saving)} title={`Repeat every year from ${year}`}>
                                                            <Repeat size={14} />
                                                        </button>
                                                    )}
                                                    <button type="button" onClick={() => setConfirmFrom(g.from)} style={buttonStyle('ghost')} title={recurring ? 'Stop or remove this holiday' : 'Remove holiday'}><Trash2 size={14} /></button>
                                                </>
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
                <RecountList
                    ctx={ctx}
                    items={stale}
                    intro={stale.length === 1
                        ? `1 entry in ${year} covers a holiday but its day count doesn't match.`
                        : `${stale.length} entries in ${year} cover a holiday but their day count doesn't match.`}
                    zeroText="falls only on holidays — delete it under Time Off"
                />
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

            <WeekendCard ctx={ctx} />
            <HolidaysCard ctx={ctx} saving={saving} save={(publicHolidays, done) => saveSettings({ publicHolidays }, () => { done(); ctx.onHolidaysChanged?.(); })} />
        </div>
    );
};

export default RulesPanel;
