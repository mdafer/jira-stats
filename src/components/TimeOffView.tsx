import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plane, Download, FileSpreadsheet, Stethoscope, Lock } from 'lucide-react';
import type { JiraTask } from '../types/jira';
import { timeOffApi, type TimeOffData, type TimeOffLogEntry } from '../services/timeOffService';
import { exportSickLeaveWord, exportTimeOffCsv, exportTimeOffWord } from '../utils/timeOffExport';
import { useAuth } from '../auth/AuthContext';
import { canManageTimeOff } from '../constants/permissions';
import { expandHolidays } from '../utils/timeOffUtils';
import type { TimeOffCtx } from './timeoff/context';
import { buttonStyle, errorMessage, inputStyle, labelStyle } from './timeoff/styles';
import { Pill } from './timeoff/ui';
import EntriesPanel from './timeoff/EntriesPanel';
import AnnualLeavePanel from './timeoff/AnnualLeavePanel';
import SickLeavePanel from './timeoff/SickLeavePanel';
import MembersPanel from './timeoff/MembersPanel';
import RulesPanel from './timeoff/RulesPanel';
import ChangeLog from './timeoff/ChangeLog';

interface TimeOffViewProps {
    /** Jira tasks (unused here today; kept so the view can link to Jira later). */
    data: JiraTask[];
    workDays: number[];
    /** Called after public holidays are edited, so the Jira views recount working days. */
    onHolidaysChanged?: () => void;
    /** Admins only: saves the work week (and so the weekend). */
    onUpdateWorkDays?: (days: number[]) => Promise<string | null>;
}

const SECTIONS = [
    { key: 'entries', label: 'Time Off', managersOnly: false },
    { key: 'annual', label: 'Annual Leave', managersOnly: false },
    { key: 'sick', label: 'Sick Leave', managersOnly: false },
    { key: 'members', label: 'Members', managersOnly: true },
    { key: 'rules', label: 'Rules', managersOnly: false },
] as const;
type SectionKey = typeof SECTIONS[number]['key'];

const TimeOffView: React.FC<TimeOffViewProps> = ({ workDays, onHolidaysChanged, onUpdateWorkDays }) => {
    const { user } = useAuth();
    const canEdit = canManageTimeOff(user.role);
    const currentYear = new Date().getFullYear();
    const [year, setYear] = useState(currentYear);
    const [section, setSection] = useState<SectionKey>(canEdit ? 'entries' : 'annual');
    const [data, setData] = useState<TimeOffData | null>(null);
    const [log, setLog] = useState<TimeOffLogEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [exporting, setExporting] = useState<string | null>(null);

    const fetchAll = useCallback(
        () => Promise.all([timeOffApi.load(), canEdit ? timeOffApi.log(year) : Promise.resolve({ log: [] })]),
        [year, canEdit],
    );
    const apply = useCallback(([all, logRes]: Awaited<ReturnType<typeof fetchAll>>) => {
        setData(all);
        setLog(logRes.log);
        setError(null);
    }, []);
    const fail = useCallback((e: unknown) => setError(`Could not load time off: ${errorMessage(e)}`), []);

    const reload = useCallback(async () => {
        try {
            apply(await fetchAll());
        } catch (e) {
            fail(e);
        }
    }, [fetchAll, apply, fail]);

    // Load on open and when the year changes; ignore a response that arrives after leaving.
    useEffect(() => {
        let active = true;
        fetchAll().then(r => { if (active) apply(r); }, e => { if (active) fail(e); });
        return () => { active = false; };
    }, [fetchAll, apply, fail]);

    const yearOptions = useMemo(() => {
        const years = new Set([currentYear - 1, currentYear, currentYear + 1, year]);
        data?.entries.forEach(e => years.add(e.year));
        data?.closures.forEach(c => years.add(c.year));
        return Array.from(years).sort((a, b) => b - a);
    }, [data, currentYear, year]);

    const membersByName = useMemo(() => new Map((data?.members || []).map(m => [m.name, m])), [data]);
    // Every holiday date, recurring ones repeated for each year time off can be entered for.
    const holidays = useMemo(() => expandHolidays(data?.settings.publicHolidays || [], 1990, 2100), [data]);
    const holidaySet = useMemo(() => new Set(holidays.map(h => h.date)), [holidays]);
    const closedYears = useMemo(() => new Set((data?.closures || []).map(c => c.year)), [data]);
    const isClosed = useCallback((y: number) => closedYears.has(y), [closedYears]);

    const runExport = async (kind: string, fn: () => Promise<void> | void) => {
        setExporting(kind);
        try {
            await fn();
        } catch (e) {
            setError(`Export failed: ${errorMessage(e)}`);
        } finally {
            setExporting(null);
        }
    };

    const ctx: TimeOffCtx | null = data && {
        data, year, setYear, yearOptions, workDays, canEdit, reload, membersByName, holidays, holidaySet, isClosed, onHolidaysChanged,
        updateWorkDays: onUpdateWorkDays,
    };
    const hasYearEntries = !!data?.entries.some(e => e.year === year);
    const hasSick = !!data?.entries.some(e => e.year === year && e.type === 'Sick');
    const sections = SECTIONS.filter(s => canEdit || !s.managersOnly);
    const unlinkedMember = !canEdit && !user.memberName;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="card glass-morphism">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                    <Plane color="#6366f1" />
                    <h3 style={{ margin: 0 }}>{canEdit ? 'Time Off' : 'My Time Off'}</h3>
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
                    {canEdit
                        ? 'Days off, annual leave balances and sick-leave coverage per team member, under Lebanese Labour Law or a custom rule set. Every change is recorded in the change log.'
                        : 'Your days off, annual leave balance and sick-leave coverage. Ask HR to make any change.'}
                </p>

                {unlinkedMember && (
                    <div style={{ fontSize: '0.85rem', color: 'var(--warning)', marginBottom: '1rem' }}>
                        Your account isn't linked to a team member yet, so there is nothing to show. Ask an admin to link it.
                    </div>
                )}

                {/* Controls */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end', marginBottom: '1.25rem' }}>
                    <label style={labelStyle}>
                        Year
                        <select value={year} onChange={e => setYear(Number(e.target.value))} style={inputStyle}>
                            {yearOptions.map(y => <option key={y} value={y}>{y}{closedYears.has(y) ? ' (closed)' : ''}</option>)}
                        </select>
                    </label>
                    {closedYears.has(year) && (
                        <span style={{ paddingBottom: '0.5rem' }}>
                            <Pill color="#94a3b8" title="Balances are frozen and entries can't change. Admin/HR can reopen it on the Annual Leave view.">
                                <Lock size={11} style={{ verticalAlign: '-1px' }} /> {year} is closed
                            </Pill>
                        </span>
                    )}
                    {canEdit && (
                        <div style={{ display: 'flex', gap: '0.75rem', marginLeft: 'auto', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => data && runExport('word', () => exportTimeOffWord(data, year))}
                                disabled={!data || !!exporting}
                                style={buttonStyle('secondary', !data || !!exporting)}
                                title={`Whole team for ${year}: annual leave balances, time off by type, sick leave and every entry`}
                            >
                                <Download size={16} /> {exporting === 'word' ? 'Generating…' : 'Team report (Word)'}
                            </button>
                            <button
                                type="button"
                                onClick={() => data && runExport('sick', () => exportSickLeaveWord(data, year))}
                                disabled={!hasSick || !!exporting}
                                style={buttonStyle('secondary', !hasSick || !!exporting)}
                                title={hasSick ? `Sick-leave pay coverage and medical reports for ${year}` : `No sick leave recorded for ${year}`}
                            >
                                <Stethoscope size={16} /> {exporting === 'sick' ? 'Generating…' : 'Sick leave report'}
                            </button>
                            <button
                                type="button"
                                onClick={() => data && runExport('csv', () => exportTimeOffCsv(data, year))}
                                disabled={!hasYearEntries || !!exporting}
                                style={buttonStyle('secondary', !hasYearEntries || !!exporting)}
                                title={hasYearEntries ? `All ${year} entries as CSV` : `No time off recorded for ${year}`}
                            >
                                <FileSpreadsheet size={16} /> CSV
                            </button>
                        </div>
                    )}
                </div>

                {error && <div style={{ fontSize: '0.85rem', color: 'var(--danger)', marginBottom: '1rem' }}>{error}</div>}

                {/* Section tabs */}
                <div style={{ display: 'flex', gap: '0.25rem', borderBottom: '1px solid var(--border)', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
                    {sections.map(s => {
                        const active = s.key === section;
                        return (
                            <button
                                key={s.key}
                                type="button"
                                onClick={() => setSection(s.key)}
                                style={{
                                    background: 'none',
                                    border: 'none',
                                    borderBottom: `2px solid ${active ? 'var(--primary)' : 'transparent'}`,
                                    color: active ? 'white' : 'var(--text-muted)',
                                    fontWeight: active ? 600 : 500,
                                    padding: '0.6rem 1rem',
                                    marginBottom: -1,
                                    cursor: 'pointer',
                                    fontSize: '0.875rem',
                                }}
                            >
                                {s.label}
                            </button>
                        );
                    })}
                </div>

                {!ctx ? (
                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{error ? '' : 'Loading…'}</div>
                ) : (
                    <>
                        {section === 'entries' && <EntriesPanel ctx={ctx} />}
                        {section === 'annual' && <AnnualLeavePanel ctx={ctx} />}
                        {section === 'sick' && <SickLeavePanel ctx={ctx} />}
                        {section === 'members' && canEdit && <MembersPanel ctx={ctx} />}
                        {section === 'rules' && <RulesPanel ctx={ctx} />}
                    </>
                )}
            </div>

            {canEdit && <ChangeLog year={year} log={log} />}
        </div>
    );
};

export default TimeOffView;
