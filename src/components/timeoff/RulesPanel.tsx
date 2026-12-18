import React, { useMemo, useState } from 'react';
import { Scale, Pencil, Plus, Trash2, RotateCcw, CalendarOff } from 'lucide-react';
import { timeOffApi, type LeaveRules, type Policy, type PublicHoliday } from '../../services/timeOffService';
import { ANNUAL_LEAVE_TYPE, POLICY_LABELS, annualTierLabel, daysAsMonths, sickTierLabel } from '../../utils/leavePolicy';
import type { TimeOffCtx } from './context';
import { ErrorText, Pill } from './ui';
import { buttonStyle, errorMessage, formatShortDate, inputStyle, mutedText, num } from './styles';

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

/** Public holidays for the selected year. Used to pre-fill working days on new entries. */
const HolidaysCard: React.FC<{
    ctx: TimeOffCtx;
    saving: boolean;
    save: (holidays: PublicHoliday[], done: () => void) => void;
}> = ({ ctx, saving, save }) => {
    const { data, year, canEdit } = ctx;
    const all = data.settings.publicHolidays;
    const thisYear = useMemo(() => all.filter(h => h.date.startsWith(`${year}-`)), [all, year]);
    const [adding, setAdding] = useState<PublicHoliday | null>(null);
    const [confirmDate, setConfirmDate] = useState<string | null>(null);

    const add = () => {
        if (!adding) return;
        save([...all.filter(h => h.date !== adding.date), { date: adding.date, name: adding.name.trim() }], () => setAdding(null));
    };

    return (
        <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1.25rem', background: 'rgba(15,23,42,0.35)', marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <CalendarOff size={16} color="#6366f1" />
                <h4 style={{ margin: 0 }}>Public holidays {year}</h4>
                {canEdit && !adding && (
                    <button type="button" onClick={() => setAdding({ date: `${year}-01-01`, name: '' })} style={{ ...buttonStyle('secondary'), marginLeft: 'auto' }}>
                        <Plus size={14} /> Add holiday
                    </button>
                )}
            </div>
            <p style={{ ...mutedText, fontSize: '0.8rem', marginTop: 0 }}>
                Holidays on a working day are left out when the day count of a new or edited entry is pre-filled. Existing entries are not changed.
                Religious holidays move each year, so enter each year's dates as announced.
            </p>
            {adding && (
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                    <input type="date" value={adding.date} min={`${year}-01-01`} max={`${year}-12-31`} onChange={e => setAdding({ ...adding, date: e.target.value })} style={{ ...inputStyle, width: 160 }} />
                    <input value={adding.name} placeholder="e.g. Independence Day" onChange={e => setAdding({ ...adding, name: e.target.value })} style={{ ...inputStyle, flex: 1, minWidth: 200 }} autoFocus />
                    <button type="button" disabled={saving || !adding.date || !adding.name.trim()} onClick={add} style={buttonStyle('primary', saving || !adding.date || !adding.name.trim())}>
                        {all.some(h => h.date === adding.date) ? 'Replace' : 'Add'}
                    </button>
                    <button type="button" onClick={() => setAdding(null)} style={buttonStyle('ghost')}>Cancel</button>
                </div>
            )}
            {thisYear.length === 0 ? (
                <div style={{ ...mutedText, fontSize: '0.85rem' }}>No public holidays entered for {year}.</div>
            ) : (
                <table>
                    <thead><tr><th>Date</th><th>Day</th><th>Holiday</th>{canEdit && <th></th>}</tr></thead>
                    <tbody>
                        {thisYear.map(h => (
                            <tr key={h.date}>
                                <td style={{ whiteSpace: 'nowrap' }}>{formatShortDate(h.date)}</td>
                                <td>{WEEKDAY.format(new Date(`${h.date}T00:00:00`))}</td>
                                <td>{h.name}</td>
                                {canEdit && (
                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                        {confirmDate === h.date ? (
                                            <>
                                                <button type="button" disabled={saving} onClick={() => save(all.filter(x => x.date !== h.date), () => setConfirmDate(null))} style={buttonStyle('danger', saving)}>Remove</button>
                                                <button type="button" onClick={() => setConfirmDate(null)} style={buttonStyle('ghost')}>Cancel</button>
                                            </>
                                        ) : (
                                            <button type="button" onClick={() => setConfirmDate(h.date)} style={buttonStyle('ghost')} title="Remove holiday"><Trash2 size={14} /></button>
                                        )}
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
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

            <HolidaysCard ctx={ctx} saving={saving} save={(publicHolidays, done) => saveSettings({ publicHolidays }, done)} />
        </div>
    );
};

export default RulesPanel;
