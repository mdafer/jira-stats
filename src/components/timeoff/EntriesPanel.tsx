import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight, AlertTriangle, FileCheck2, FileX2, Lock } from 'lucide-react';
import { timeOffApi, type TimeOffEntry, type TimeOffInput } from '../../services/timeOffService';
import { formatDays, formatEntryDates, isDated, parseIsoLocal, splitByYear, summarizeByMember, toIsoDate, typesInUse, uncountedDays, workDaysBetween, type UncountedRun } from '../../utils/timeOffUtils';
import { ANNUAL_LEAVE_TYPE, SICK_TYPE } from '../../utils/leavePolicy';
import { employedIn, type TimeOffCtx } from './context';
import { ConfirmDelete, EmptyState, ErrorText, FormBox, HelpTip, Pill, TypeBadge } from './ui';
import { buttonStyle, errorMessage, inputStyle, labelStyle } from './styles';

interface FormState {
    id: number | null;
    member: string;
    type: string;
    datesKnown: boolean;
    startDate: string;
    endDate: string;
    year: number;
    days: string;
    /** When the dates run into the next year: days for each year's part. */
    splitDays: string[];
    note: string;
    medicalReport: boolean;
    medicalReportRef: string;
}

const emptyForm = (year: number, workDays: number[], holidays: ReadonlySet<string>, member = ''): FormState => {
    const now = new Date();
    // Default the date pickers into the selected year so the entry lands where the user is looking.
    const base = now.getFullYear() === year ? toIsoDate(now) : `${year}-01-01`;
    return {
        id: null, member, type: ANNUAL_LEAVE_TYPE, datesKnown: true, startDate: base, endDate: base, year,
        days: String(workDaysBetween(base, base, workDays, holidays)), splitDays: [], note: '', medicalReport: false, medicalReportRef: '',
    };
};

// While a date is typed the browser reports partial values (e.g. year 0002), so day counts are
// only worked out once both dates are complete and in order.
const plausibleDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(iso.slice(0, 4)) >= 1990 && Number(iso.slice(0, 4)) <= 2100;

/** The range cut at each new year, or null while it is incomplete or reversed. */
const rangeParts = (startIso: string, endIso: string) =>
    plausibleDate(startIso) && plausibleDate(endIso) && startIso <= endIso ? splitByYear(startIso, endIso) : null;

// Built in parts: with a year, en-GB adds a comma after the weekday ("Sun, 3 Jan 2027").
const fmtRunDay = (iso: string, withYear: boolean) => {
    const d = parseIsoLocal(iso);
    const day = d.toLocaleDateString('en-GB', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
    return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${day}`;
};

/** "Thu 24 Dec" or "Sat 26 – Sun 27 Dec", with the year when it isn't the year the range starts in. */
const runDates = (r: UncountedRun, startYear: string) => {
    const withYear = !r.startDate.startsWith(startYear);
    return r.startDate === r.endDate
        ? fmtRunDay(r.startDate, withYear)
        : `${fmtRunDay(r.startDate, false)} – ${fmtRunDay(r.endDate, withYear || !r.endDate.startsWith(startYear))}`;
};

const runReason = (r: UncountedRun) => {
    if (r.reason === 'holiday') return `${r.names.join(', ')} (public holiday)`;
    return r.names.length ? `Weekend (also ${r.names.join(', ')})` : 'Weekend';
};

/** Runs listed before "Show all", so long ranges don't push the form down. */
const UNCOUNTED_PREVIEW = 6;

const formFromEntry = (e: TimeOffEntry): FormState => ({
    id: e.id,
    member: e.member,
    type: e.type,
    datesKnown: isDated(e),
    startDate: e.startDate || `${e.year}-01-01`,
    endDate: e.endDate || `${e.year}-01-01`,
    year: e.year,
    days: String(e.days),
    splitDays: [],
    note: e.note,
    medicalReport: e.medicalReport,
    medicalReportRef: e.medicalReportRef,
});

const EntriesPanel: React.FC<{ ctx: TimeOffCtx }> = ({ ctx }) => {
    const { data, year, workDays, canEdit, holidaySet } = ctx;
    const yearClosed = ctx.isClosed(year);
    const editable = canEdit && !yearClosed;
    // The form only offers people employed in the selected year.
    const selectableMembers = useMemo(() => data.members.filter(m => employedIn(m, year)), [data.members, year]);
    const [form, setForm] = useState<FormState | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    // Members only ever see their own record, so open it straight away.
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set(ctx.canEdit ? [] : ctx.data.members.map(m => m.name)));
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [showAllUncounted, setShowAllUncounted] = useState(false);

    const entries = useMemo(() => data.entries.filter(e => e.year === year), [data.entries, year]);
    const summaries = useMemo(() => summarizeByMember(entries), [entries]);
    const usedTypes = useMemo(() => typesInUse(entries, data.types), [entries, data.types]);
    const teamTotal = summaries.reduce((s, m) => s + m.total, 0);
    const teamUnscheduled = summaries.reduce((s, m) => s + m.unscheduled, 0);

    const updateForm = (patch: Partial<FormState>) => {
        setForm(prev => {
            if (!prev) return prev;
            const next = { ...prev, ...patch };
            // Sick leave always has dates: its pay coverage depends on when it was taken.
            if (next.type === SICK_TYPE) next.datesKnown = true;
            // Every value the date input emits is kept, even the empty or partial ones Chrome sends while a
            // date is being typed: writing an older value back resets the input mid-typing. Neither date is
            // moved to fit the other, and days are counted only once both dates are complete and in order.
            const parts = rangeParts(next.startDate, next.endDate);
            if (parts && parts.length <= 3 && next.datesKnown && ('startDate' in patch || 'endDate' in patch || patch.datesKnown || (patch.type && !prev.datesKnown))) {
                // Each year's part is pre-filled with its own working days.
                const counts = parts.map(p => workDaysBetween(p.startDate, p.endDate, workDays, holidaySet));
                next.splitDays = parts.length > 1 ? counts.map(String) : [];
                next.days = String(counts.reduce((a, b) => a + b, 0));
            }
            return next;
        });
        setFormError(null);
    };

    const openNew = (member = '') => {
        setForm(emptyForm(year, workDays, holidaySet, member));
        setFormError(null);
        setShowAllUncounted(false);
    };

    const openEdit = (e: TimeOffEntry) => {
        setForm(formFromEntry(e));
        setFormError(null);
        setShowAllUncounted(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const overlapWarning = useMemo(() => {
        if (!form || !form.datesKnown || !form.member.trim() || !rangeParts(form.startDate, form.endDate)) return null;
        const clash = data.entries.find(e =>
            e.id !== form.id &&
            e.member === form.member.trim() &&
            isDated(e) &&
            e.startDate! <= form.endDate &&
            e.endDate! >= form.startDate,
        );
        return clash ? `Overlaps existing ${clash.type.toLowerCase()} on ${formatEntryDates(clash)}` : null;
    }, [form, data.entries]);

    // Days in the chosen range left out of the pre-filled count, and why, so the number can be checked.
    const uncounted = useMemo(() => {
        if (!form || !form.datesKnown || !rangeParts(form.startDate, form.endDate)) return [];
        return uncountedDays(form.startDate, form.endDate, workDays, data.settings.publicHolidays);
    }, [form, workDays, data.settings.publicHolidays]);

    // Employment-date check mirrors the server so the user sees it before saving.
    const employmentWarning = useMemo(() => {
        const m = form && ctx.membersByName.get(form.member);
        if (!form || !m) return null;
        if (form.datesKnown && !rangeParts(form.startDate, form.endDate)) return null;
        const first = form.datesKnown ? form.startDate : `${form.year}-12-31`;
        const last = form.datesKnown ? form.endDate : `${form.year}-01-01`;
        if (first < m.startDate) return `${m.name} only started on ${m.startDate}.`;
        if (m.endDate && last > m.endDate) return `${m.name} left on ${m.endDate}.`;
        return null;
    }, [form, ctx.membersByName]);

    const save = async () => {
        if (!form) return;
        const days = Number(form.days);
        const isSick = form.type === SICK_TYPE;
        const input: TimeOffInput = {
            member: form.member.trim(),
            type: form.type,
            startDate: form.datesKnown ? form.startDate : null,
            endDate: form.datesKnown ? form.endDate : null,
            year: form.datesKnown ? Number(form.startDate.slice(0, 4)) : form.year,
            days,
            note: form.note.trim(),
            medicalReport: isSick && form.medicalReport,
            medicalReportRef: isSick ? form.medicalReportRef.trim() : '',
        };
        if (!input.member) return setFormError('Choose a member.');
        if (employmentWarning) return setFormError(employmentWarning);

        const parts = form.datesKnown ? rangeParts(form.startDate, form.endDate) : [];
        if (!parts) return setFormError('Check the dates: "To" must be a full date on or after "From".');
        if (parts.length > 3) return setFormError('Time off can run into the next year, but not span more than three years.');

        // Time off running into the next year is saved as one entry per year. A year whose part has
        // no working days (e.g. New Year's Day and a weekend) gets no entry.
        let toSave: TimeOffInput[] = [input];
        if (parts.length > 1) {
            const withDays: TimeOffInput[] = [];
            for (const [i, p] of parts.entries()) {
                const d = Number(form.splitDays[i] || 0);
                if (!Number.isFinite(d) || d < 0) return setFormError(`Days in ${p.year} can't be negative.`);
                if (Math.round(d * 2) !== d * 2) return setFormError(`Days in ${p.year} must be in half-day steps.`);
                if (d > 0) withDays.push({ ...input, year: p.year, startDate: p.startDate, endDate: p.endDate, days: d });
            }
            if (withDays.length === 0) return setFormError('There are no days to record: none of these dates is a working day.');
            if (withDays.some((e, i) => i > 0 && e.year !== withDays[i - 1].year + 1)) {
                return setFormError('Record the years separately: the middle year has no days.');
            }
            toSave = withDays;
        } else {
            if (!Number.isFinite(days) || days <= 0) return setFormError('Days must be greater than 0.');
            if (Math.round(days * 2) !== days * 2) return setFormError('Days must be in half-day steps (e.g. 0.5, 1, 2.5).');
        }

        setSaving(true);
        try {
            if (toSave.length > 1) await timeOffApi.saveSplitEntries(form.id, toSave);
            else if (form.id === null) await timeOffApi.createEntry(toSave[0]);
            else await timeOffApi.updateEntry(form.id, toSave[0]);
            setExpanded(prev => new Set(prev).add(input.member));
            setForm(null);
            if (toSave[0].year !== year) ctx.setYear(toSave[0].year);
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
            await timeOffApi.deleteEntry(id);
            if (form?.id === id) setForm(null);
            await ctx.reload();
        } catch (e) {
            setActionError(`Delete failed: ${errorMessage(e)}`);
        }
    };

    const toggleExpanded = (member: string) =>
        setExpanded(prev => {
            const next = new Set(prev);
            if (next.has(member)) next.delete(member);
            else next.add(member);
            return next;
        });

    const renderForm = () => {
        if (!form) return null;
        const isEdit = form.id !== null;
        const isSick = form.type === SICK_TYPE;
        const yearParts = (form.datesKnown && rangeParts(form.startDate, form.endDate)) || [];
        const reversed = form.datesKnown && plausibleDate(form.startDate) && plausibleDate(form.endDate) && form.startDate > form.endDate;
        const counted = yearParts.length > 1 ? yearParts.filter((_, i) => Number(form.splitDays[i] || 0) > 0) : yearParts;
        const skipped = yearParts.length > 1 ? yearParts.filter((_, i) => !(Number(form.splitDays[i] || 0) > 0)) : [];
        return (
            <FormBox title={isEdit ? 'Edit time off' : 'Add time off'} onClose={() => setForm(null)}>
                {!isSick && (
                    <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden', marginBottom: '1rem' }}>
                        {[
                            { known: true, label: 'Specific dates' },
                            { known: false, label: 'Dates not known yet' },
                        ].map(opt => (
                            <button
                                key={opt.label}
                                type="button"
                                onClick={() => updateForm({ datesKnown: opt.known })}
                                style={{
                                    padding: '0.45rem 0.9rem',
                                    fontSize: '0.8rem',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: form.datesKnown === opt.known ? 'white' : 'var(--text-muted)',
                                    background: form.datesKnown === opt.known ? 'var(--primary)' : 'transparent',
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end' }}>
                    <label style={{ ...labelStyle, minWidth: 200 }}>
                        Member
                        <select value={form.member} onChange={e => updateForm({ member: e.target.value })} style={inputStyle} autoFocus={!isEdit}>
                            <option value="">— choose —</option>
                            {selectableMembers.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}
                            {form.member && !selectableMembers.some(m => m.name === form.member) && (
                                <option value={form.member}>{form.member} (not a current member)</option>
                            )}
                        </select>
                    </label>
                    <label style={labelStyle}>
                        Type
                        <select value={form.type} onChange={e => updateForm({ type: e.target.value })} style={inputStyle}>
                            {data.types.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                    </label>

                    {form.datesKnown ? (
                        <>
                            <label style={labelStyle}>
                                From
                                <input type="date" value={form.startDate} onChange={e => updateForm({ startDate: e.target.value })} style={inputStyle} />
                            </label>
                            <label style={labelStyle}>
                                To
                                <input type="date" value={form.endDate} min={form.startDate} onChange={e => updateForm({ endDate: e.target.value })} style={inputStyle} />
                            </label>
                        </>
                    ) : (
                        <label style={labelStyle}>
                            Year
                            <select value={form.year} onChange={e => updateForm({ year: Number(e.target.value) })} style={inputStyle}>
                                {ctx.yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                        </label>
                    )}

                    {yearParts.length > 1 ? yearParts.map((p, i) => (
                        <label key={p.year} style={{ ...labelStyle, width: 120 }}>
                            Days in {p.year}
                            <input
                                type="number"
                                min={0}
                                step={0.5}
                                value={form.splitDays[i] ?? ''}
                                onChange={e => {
                                    const splitDays = [...form.splitDays];
                                    splitDays[i] = e.target.value;
                                    updateForm({ splitDays });
                                }}
                                style={inputStyle}
                                title={`Working days from ${formatEntryDates(p)}; adjust for half days`}
                            />
                        </label>
                    )) : (
                        <label style={{ ...labelStyle, width: 110 }}>
                            Working days
                            <input
                                type="number"
                                min={0.5}
                                step={0.5}
                                value={form.days}
                                onChange={e => updateForm({ days: e.target.value })}
                                style={inputStyle}
                                title={form.datesKnown ? 'Work days in the range; adjust for half days or holidays' : 'Number of days off'}
                            />
                        </label>
                    )}
                </div>
                {yearParts.length > 1 && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--accent)', marginTop: '0.6rem' }}>
                        {counted.length > 1
                            ? <>Runs into {yearParts[yearParts.length - 1].year}: saved as {counted.length} entries, one per year
                                ({counted.map(p => formatEntryDates(p)).join(' and ')}), so each counts against its own year.</>
                            : counted.length === 1 && <>Saved as one entry, {formatEntryDates(counted[0])}.</>}
                        {skipped.length > 0 && <>
                            {' '}{skipped.map(p => formatEntryDates(p)).join(' and ')} {skipped.length === 1 ? 'has' : 'have'} no working
                            days (public holidays and days off), so nothing is recorded for {skipped.map(p => p.year).join(' or ')}.
                        </>}
                    </div>
                )}
                {uncounted.length > 0 && (() => {
                    const total = uncounted.reduce((s, r) => s + r.days, 0);
                    const calendarDays = Math.round((parseIsoLocal(form.endDate).getTime() - parseIsoLocal(form.startDate).getTime()) / 86_400_000) + 1;
                    const shown = showAllUncounted ? uncounted : uncounted.slice(0, UNCOUNTED_PREVIEW);
                    const startYear = form.startDate.slice(0, 4);
                    return (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-main)' }}>
                                Not counted: {formatDays(total)} of {formatDays(calendarDays)}
                                <HelpTip label="Why aren't these days counted?">
                                    Only working days count as time off. The weekend days and public holidays are set under Rules
                                    (an admin sets the weekend). A holiday that falls on a weekend is listed as the weekend.
                                </HelpTip>
                            </div>
                            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem', lineHeight: 1.6 }}>
                                {shown.map(r => (
                                    <li key={r.startDate}>
                                        <span style={{ color: 'var(--text-main)' }}>{runDates(r, startYear)}</span> — {runReason(r)}
                                    </li>
                                ))}
                            </ul>
                            {uncounted.length > UNCOUNTED_PREVIEW && (
                                <button
                                    type="button"
                                    onClick={() => setShowAllUncounted(v => !v)}
                                    style={{ background: 'none', border: 'none', padding: 0, marginTop: '0.2rem', color: 'var(--primary)', cursor: 'pointer', fontSize: '0.8rem' }}
                                >
                                    {showAllUncounted ? 'Show fewer' : `Show all ${uncounted.length}`}
                                </button>
                            )}
                        </div>
                    );
                })()}
                {reversed && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.6rem' }}>
                        <AlertTriangle size={14} /> "To" is before "From".
                    </div>
                )}

                {isSick && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end', marginTop: '1rem' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer', paddingBottom: '0.5rem' }}>
                            <input
                                type="checkbox"
                                checked={form.medicalReport}
                                onChange={e => updateForm({ medicalReport: e.target.checked })}
                                style={{ accentColor: 'var(--primary)', width: 16, height: 16 }}
                            />
                            Medical report received
                        </label>
                        <label style={{ ...labelStyle, minWidth: 260 }}>
                            Report reference <span style={{ opacity: 0.7 }}>(doctor, certificate no., file link…)</span>
                            <input value={form.medicalReportRef} onChange={e => updateForm({ medicalReportRef: e.target.value })} maxLength={200} style={inputStyle} />
                        </label>
                    </div>
                )}

                <label style={{ ...labelStyle, marginTop: '1rem' }}>
                    Note {!form.datesKnown && <span style={{ opacity: 0.7 }}>(e.g. "planned summer trip, dates TBC")</span>}
                    <textarea
                        value={form.note}
                        onChange={e => updateForm({ note: e.target.value })}
                        rows={2}
                        maxLength={1000}
                        style={{ ...inputStyle, resize: 'vertical' }}
                    />
                </label>

                {form.datesKnown && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                        Days are pre-filled with the working days in the range: weekends and public holidays aren't counted. Adjust for half days.
                    </div>
                )}
                {employmentWarning && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--danger)', marginTop: '0.75rem' }}>
                        <AlertTriangle size={14} /> {employmentWarning}
                    </div>
                )}
                {isSick && !form.medicalReport && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.75rem' }}>
                        <AlertTriangle size={14} /> Sick leave requires a medical report — it will be flagged as missing until received.
                    </div>
                )}
                {overlapWarning && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.75rem' }}>
                        <AlertTriangle size={14} /> {overlapWarning}. Overlapping entries are refused (except two half days on the same date) — edit the existing one instead.
                    </div>
                )}
                <ErrorText>{formError}</ErrorText>

                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
                    <button type="button" onClick={save} disabled={saving} style={buttonStyle('primary', saving)}>
                        {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add time off'}
                    </button>
                    <button type="button" onClick={() => setForm(null)} style={buttonStyle('ghost')}>Cancel</button>
                </div>
            </FormBox>
        );
    };

    const renderEntryRow = (e: TimeOffEntry) => (
        <tr key={e.id}>
            <td style={{ whiteSpace: 'nowrap', fontStyle: isDated(e) ? 'normal' : 'italic', color: isDated(e) ? undefined : 'var(--text-muted)' }}>
                {formatEntryDates(e)}
            </td>
            <td>
                <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                    <TypeBadge type={e.type} />
                    {e.type === SICK_TYPE && (e.medicalReport
                        ? <span title={`Medical report received${e.medicalReportRef ? `: ${e.medicalReportRef}` : ''}`} style={{ color: 'var(--success)', display: 'inline-flex' }}><FileCheck2 size={15} /></span>
                        : <span title="Medical report missing" style={{ color: 'var(--warning)', display: 'inline-flex' }}><FileX2 size={15} /></span>)}
                </span>
            </td>
            <td style={{ whiteSpace: 'nowrap' }}>{formatDays(e.days)}</td>
            <td style={{ maxWidth: 380, color: e.note ? undefined : 'var(--text-muted)' }}>{e.note || '–'}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                {editable && confirmDeleteId !== e.id && (
                    <button type="button" onClick={() => openEdit(e)} style={buttonStyle('ghost')} title="Edit">
                        <Pencil size={15} />
                    </button>
                )}
                {editable && (
                    <ConfirmDelete
                        confirming={confirmDeleteId === e.id}
                        onAsk={() => setConfirmDeleteId(e.id)}
                        onConfirm={() => remove(e.id)}
                        onCancel={() => setConfirmDeleteId(null)}
                        icon={<Trash2 size={15} />}
                    />
                )}
            </td>
        </tr>
    );

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginBottom: '1rem', fontSize: '0.85rem', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                <span>Members with time off: <strong style={{ color: 'white' }}>{summaries.length}</strong></span>
                <span>Total days: <strong style={{ color: 'white' }}>{formatDays(teamTotal)}</strong></span>
                {teamUnscheduled > 0 && <span>Dates TBD: <strong style={{ color: 'white' }}>{formatDays(teamUnscheduled)}</strong></span>}
                {editable && (
                    <button type="button" onClick={() => openNew()} style={{ ...buttonStyle('primary'), marginLeft: 'auto' }}>
                        <Plus size={16} /> Add time off
                    </button>
                )}
            </div>

            {canEdit && yearClosed && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                    <Lock size={14} /> {year} is closed, so its entries are read-only. Reopen it on the Annual Leave view to make corrections.
                </div>
            )}

            <ErrorText>{actionError}</ErrorText>
            {renderForm()}

            {entries.length === 0 ? (
                <EmptyState>No time off recorded for {year}.</EmptyState>
            ) : (
                <div className="table-container" style={{ marginTop: 0 }}>
                    <table>
                        <thead>
                            <tr>
                                <th>Member</th>
                                {usedTypes.map(t => <th key={t}>{t}</th>)}
                                <th>
                                    Scheduled
                                    <HelpTip>Days off in {year} with dates, all types together.</HelpTip>
                                </th>
                                <th>
                                    Dates TBD
                                    <HelpTip>Days off recorded for {year} whose dates are not known yet.</HelpTip>
                                </th>
                                <th>
                                    Total
                                    <HelpTip>
                                        Scheduled + Dates TBD. Each entry's days are the working days in its range minus public holidays, as
                                        pre-filled when it was saved (or as adjusted by hand).
                                    </HelpTip>
                                </th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {summaries.map(m => {
                                const open = expanded.has(m.member);
                                const missing = m.entries.filter(e => e.type === SICK_TYPE && !e.medicalReport).length;
                                return (
                                    <React.Fragment key={m.member}>
                                        <tr onClick={() => toggleExpanded(m.member)} style={{ cursor: 'pointer' }}>
                                            <td style={{ fontWeight: 600 }}>
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                                    {m.member}
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                                                        · {m.entries.length} entr{m.entries.length === 1 ? 'y' : 'ies'}
                                                    </span>
                                                    {missing > 0 && <Pill color="#f59e0b" title="Sick leave without a medical report">{missing} report{missing === 1 ? '' : 's'} missing</Pill>}
                                                </span>
                                            </td>
                                            {usedTypes.map(t => (
                                                <td key={t} style={{ color: m.byType[t] ? undefined : 'var(--text-muted)' }}>{m.byType[t] || '–'}</td>
                                            ))}
                                            <td>{m.scheduled || '–'}</td>
                                            <td style={{ color: m.unscheduled ? 'var(--warning)' : 'var(--text-muted)' }}>{m.unscheduled || '–'}</td>
                                            <td style={{ fontWeight: 700 }}>{m.total}</td>
                                            <td style={{ textAlign: 'right' }}>
                                                {editable && ctx.membersByName.has(m.member) && (
                                                    <button
                                                        type="button"
                                                        onClick={ev => { ev.stopPropagation(); openNew(m.member); }}
                                                        style={buttonStyle('ghost')}
                                                        title={`Add time off for ${m.member}`}
                                                    >
                                                        <Plus size={15} />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                        {open && (
                                            <tr>
                                                <td colSpan={usedTypes.length + 5} style={{ background: 'rgba(15,23,42,0.45)', padding: '0.5rem 1rem 1rem 2.25rem' }}>
                                                    <table>
                                                        <thead>
                                                            <tr>
                                                                <th>Dates</th>
                                                                <th>Type</th>
                                                                <th>Days</th>
                                                                <th>Note</th>
                                                                <th></th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>{m.entries.map(renderEntryRow)}</tbody>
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
            )}
        </div>
    );
};

export default EntriesPanel;
