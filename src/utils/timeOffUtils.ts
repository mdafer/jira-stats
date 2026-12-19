import type { PublicHoliday, TimeOffEntry } from '../services/timeOffService';
import { workDaysInRange } from './dateUtils.ts';

/** Parse yyyy-mm-dd as a local date (new Date('yyyy-mm-dd') would be UTC midnight). */
export const parseIsoLocal = (iso: string): Date => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
};

export const toIsoDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const fmtDay = (d: Date, withYear: boolean) =>
    d.toLocaleDateString('en-GB', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

/** "5 Jan 2026", "5 Jan – 9 Jan 2026", or "Dates TBD". */
export const formatEntryDates = (e: Pick<TimeOffEntry, 'startDate' | 'endDate'>): string => {
    if (!e.startDate || !e.endDate) return 'Dates TBD';
    const s = parseIsoLocal(e.startDate);
    if (e.startDate === e.endDate) return fmtDay(s, true);
    return `${fmtDay(s, false)} – ${fmtDay(parseIsoLocal(e.endDate), true)}`;
};

export const formatDays = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} day${n === 1 ? '' : 's'}`;

/** Default day count for a date range: configured work days, minus public holidays on work days. */
export const workDaysBetween = (startIso: string, endIso: string, workDays: number[], holidays: ReadonlySet<string> = new Set()): number => {
    if (!startIso || !endIso || startIso > endIso) return 0;
    const total = workDaysInRange(parseIsoLocal(startIso).getTime(), parseIsoLocal(endIso).getTime(), workDays);
    let off = 0;
    for (const h of holidays) {
        if (h >= startIso && h <= endIso && workDays.includes(parseIsoLocal(h).getDay())) off++;
    }
    return total - off;
};

export const isDated = (e: TimeOffEntry) => !!(e.startDate && e.endDate);

/** A run of consecutive days in a range that the pre-filled day count leaves out, and why. */
export interface UncountedRun {
    startDate: string;
    endDate: string;
    days: number;
    /** holiday: a public holiday on a working day. weekend: a day the work week leaves out. */
    reason: 'holiday' | 'weekend';
    /** Holiday names on these days; for a weekend, a holiday that falls on it anyway. */
    names: string[];
}

/** The days of a range not counted as working days, grouped into runs with the same reason. */
export const uncountedDays = (startIso: string, endIso: string, workDays: number[], holidays: readonly PublicHoliday[]): UncountedRun[] => {
    const runs: UncountedRun[] = [];
    if (!startIso || !endIso || startIso > endIso) return runs;
    const names = new Map<string, string>();
    for (const h of holidays) if (h.date >= startIso && h.date <= endIso) names.set(h.date, h.name);
    const end = parseIsoLocal(endIso);
    let prevIso = '';
    for (const d = parseIsoLocal(startIso); d <= end; d.setDate(d.getDate() + 1)) {
        const iso = toIsoDate(d);
        const name = names.get(iso);
        const reason = !workDays.includes(d.getDay()) ? 'weekend' : name !== undefined ? 'holiday' : null;
        if (reason) {
            const last = runs[runs.length - 1];
            // A holiday run continues only while the name stays the same, so each holiday is listed by name.
            if (last && last.endDate === prevIso && last.reason === reason && (reason === 'weekend' || last.names[0] === name)) {
                last.endDate = iso;
                last.days++;
                if (name !== undefined && !last.names.includes(name)) last.names.push(name);
            } else {
                runs.push({ startDate: iso, endDate: iso, days: 1, reason, names: name !== undefined ? [name] : [] });
            }
        }
        prevIso = iso;
    }
    return runs;
};

/** A date range cut at each new year: time off is recorded per calendar year. */
export const splitByYear = (startIso: string, endIso: string): { year: number; startDate: string; endDate: string }[] => {
    const parts: { year: number; startDate: string; endDate: string }[] = [];
    if (!startIso || !endIso || startIso > endIso) return parts;
    for (let y = Number(startIso.slice(0, 4)); y <= Number(endIso.slice(0, 4)); y++) {
        parts.push({
            year: y,
            startDate: y === Number(startIso.slice(0, 4)) ? startIso : `${y}-01-01`,
            endDate: y === Number(endIso.slice(0, 4)) ? endIso : `${y}-12-31`,
        });
    }
    return parts;
};

export interface MemberSummary {
    member: string;
    total: number;
    scheduled: number;
    unscheduled: number;
    byType: Record<string, number>;
    entries: TimeOffEntry[];
}

/** Per-member totals, sorted by member name. Entries: dated first (chronological), then undated. */
export const summarizeByMember = (entries: TimeOffEntry[]): MemberSummary[] => {
    const map = new Map<string, MemberSummary>();
    for (const e of entries) {
        let s = map.get(e.member);
        if (!s) {
            s = { member: e.member, total: 0, scheduled: 0, unscheduled: 0, byType: {}, entries: [] };
            map.set(e.member, s);
        }
        s.total += e.days;
        if (isDated(e)) s.scheduled += e.days;
        else s.unscheduled += e.days;
        s.byType[e.type] = (s.byType[e.type] || 0) + e.days;
        s.entries.push(e);
    }
    for (const s of map.values()) {
        s.entries.sort((a, b) => {
            if (isDated(a) !== isDated(b)) return isDated(a) ? -1 : 1;
            return (a.startDate || '').localeCompare(b.startDate || '') || a.id - b.id;
        });
    }
    return Array.from(map.values()).sort((a, b) => a.member.localeCompare(b.member));
};

/** Types that actually appear in the given entries, in the canonical order. */
export const typesInUse = (entries: TimeOffEntry[], allTypes: string[]): string[] => {
    const used = new Set(entries.map(e => e.type));
    return allTypes.filter(t => used.has(t));
};

/** Human-readable list of what changed between two versions of an entry. */
export const describeChanges = (before: TimeOffEntry, after: TimeOffEntry): string[] => {
    const changes: string[] = [];
    if (before.member !== after.member) changes.push(`Member: ${before.member} → ${after.member}`);
    if (before.type !== after.type) changes.push(`Type: ${before.type} → ${after.type}`);
    const bDates = formatEntryDates(before);
    const aDates = formatEntryDates(after);
    if (bDates !== aDates) changes.push(`Dates: ${bDates} → ${aDates}`);
    if (before.year !== after.year) changes.push(`Year: ${before.year} → ${after.year}`);
    if (before.days !== after.days) changes.push(`Days: ${before.days} → ${after.days}`);
    if (before.note !== after.note) changes.push(`Note: "${before.note || '—'}" → "${after.note || '—'}"`);
    if (!!before.medicalReport !== !!after.medicalReport) {
        changes.push(`Medical report: ${before.medicalReport ? 'yes' : 'no'} → ${after.medicalReport ? 'yes' : 'no'}`);
    }
    if ((before.medicalReportRef || '') !== (after.medicalReportRef || '')) {
        changes.push(`Report ref: "${before.medicalReportRef || '—'}" → "${after.medicalReportRef || '—'}"`);
    }
    return changes;
};

const nextIsoDay = (iso: string) => {
    const d = parseIsoLocal(iso);
    d.setDate(d.getDate() + 1);
    return toIsoDate(d);
};

/** A holiday on one date: a one-time holiday, or one year's occurrence of a recurring one. */
export interface HolidayDay {
    date: string;
    name: string;
    recurring: boolean;
    /** The stored holiday it comes from. */
    source: PublicHoliday;
}

/**
 * The holidays falling from `fromYear` to `toYear`. A recurring holiday falls on the same day each year
 * from the year of its date (to untilYear, if stopped); 29 Feb only in leap years. A one-time holiday
 * on the same date replaces it for that year.
 */
export const expandHolidays = (stored: readonly PublicHoliday[], fromYear: number, toYear: number): HolidayDay[] => {
    const byDate = new Map<string, HolidayDay>();
    for (const h of stored) {
        if (!h.recurring) continue;
        const last = Math.min(toYear, h.untilYear ?? toYear);
        for (let y = Math.max(Number(h.date.slice(0, 4)), fromYear); y <= last; y++) {
            const iso = `${y}${h.date.slice(4)}`;
            if (toIsoDate(parseIsoLocal(iso)) === iso) byDate.set(iso, { date: iso, name: h.name, recurring: true, source: h });
        }
    }
    for (const h of stored) {
        const y = Number(h.date.slice(0, 4));
        if (!h.recurring && y >= fromYear && y <= toYear) byDate.set(h.date, { date: h.date, name: h.name, recurring: false, source: h });
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
};

/** Consecutive dates of the same holiday shown as one (e.g. a three-day Eid). */
export interface HolidayGroup<T extends PublicHoliday = PublicHoliday> { from: string; to: string; name: string; dates: string[]; items: T[] }

export const groupHolidays = <T extends PublicHoliday>(holidays: readonly T[]): HolidayGroup<T>[] => {
    const groups: HolidayGroup<T>[] = [];
    for (const h of [...holidays].sort((a, b) => a.date.localeCompare(b.date))) {
        const last = groups[groups.length - 1];
        if (last && last.name === h.name && !!last.items[0].recurring === !!h.recurring && nextIsoDay(last.to) === h.date) {
            last.to = h.date;
            last.dates.push(h.date);
            last.items.push(h);
        } else {
            groups.push({ from: h.date, to: h.date, name: h.name, dates: [h.date], items: [h] });
        }
    }
    return groups;
};

/** A holiday from other years, offered for import into one year on the same calendar dates. */
export interface HolidayImportCandidate {
    key: string;
    name: string;
    /** The dates in the target year (a 29 Feb that doesn't exist that year is dropped). */
    dates: string[];
    /** Years it was entered for. */
    sourceYears: number[];
    /** Every date already has this holiday in the target year: nothing to import. */
    present: boolean;
    /** Holidays with another name already on these dates, which the import would replace for that year. */
    replaces: PublicHoliday[];
    /** Its dates differ between years, or the target year has it on other dates: likely a moving (religious) holiday. */
    moves: boolean;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * One-time holidays entered for years other than `year` (recurring ones already apply to every year),
 * grouped (same name, consecutive dates) and merged across years when name and calendar dates match,
 * with what importing each into `year` would do.
 */
export const holidayImportCandidates = (stored: readonly PublicHoliday[], year: number): HolidayImportCandidate[] => {
    const byYear = new Map<number, PublicHoliday[]>();
    for (const h of stored) {
        const y = Number(h.date.slice(0, 4));
        if (y !== year && !h.recurring) byYear.set(y, [...(byYear.get(y) ?? []), h]);
    }
    const merged = new Map<string, { name: string; monthDays: string[]; years: number[] }>();
    for (const [y, list] of byYear) {
        for (const g of groupHolidays(list)) {
            const monthDays = g.dates.map(d => d.slice(5));
            const key = `${g.name.trim().toLowerCase()}|${monthDays.join(',')}`;
            const m = merged.get(key);
            if (m) {
                if (!m.years.includes(y)) m.years.push(y);
            } else {
                merged.set(key, { name: g.name, monthDays, years: [y] });
            }
        }
    }
    const inYear = new Map(expandHolidays(stored, year, year).map(h => [h.date, h.name]));
    const out: HolidayImportCandidate[] = [];
    for (const [key, m] of merged) {
        const dates = m.monthDays
            .map(md => `${year}-${md}`)
            .filter(iso => toIsoDate(parseIsoLocal(iso)) === iso);
        if (dates.length === 0) continue;
        const otherDatesSameName = [...merged.values()].some(o => o !== m && sameName(o.name, m.name));
        const enteredElsewhereThisYear = [...inYear].some(([date, name]) => sameName(name, m.name) && !dates.includes(date));
        out.push({
            key,
            name: m.name,
            dates,
            sourceYears: [...m.years].sort((a, b) => b - a),
            present: dates.every(d => inYear.has(d) && sameName(inYear.get(d)!, m.name)),
            replaces: dates.filter(d => inYear.has(d) && !sameName(inYear.get(d)!, m.name)).map(d => ({ date: d, name: inYear.get(d)! })),
            moves: otherDatesSameName || enteredElsewhereThisYear,
        });
    }
    return out.sort((a, b) => a.dates[0].localeCompare(b.dates[0]) || a.name.localeCompare(b.name));
};
