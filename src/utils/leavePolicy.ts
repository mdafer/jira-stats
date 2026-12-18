import type {
    AnnualTier,
    CarryoverOverride,
    LeaveRules,
    Policy,
    SickTier,
    TeamMember,
    TimeOffEntry,
    YearClosure,
} from '../services/timeOffService';
// Explicit .ts extensions so `node --test` can run the unit tests without a bundler.
import { parseIsoLocal, toIsoDate } from './timeOffUtils.ts';

/** Only this type is deducted from the annual leave balance. */
export const ANNUAL_LEAVE_TYPE = 'Annual Leave';
export const SICK_TYPE = 'Sick';

export const POLICY_LABELS: Record<Policy, string> = {
    lebanese: 'Lebanese Labour Law',
    custom: 'Custom',
};

export const rulesForPolicy = (policy: Policy, lebanese: LeaveRules, custom: LeaveRules) =>
    policy === 'custom' ? custom : lebanese;

const roundHalf = (n: number) => Math.round(n * 2) / 2;

// ---------- service length ----------

/** Whole years of service completed on date d. */
export const completedYears = (start: Date, d: Date): number => {
    let y = d.getFullYear() - start.getFullYear();
    if (d.getMonth() < start.getMonth() || (d.getMonth() === start.getMonth() && d.getDate() < start.getDate())) y--;
    return y;
};

/** Whole months of service completed on date d. */
export const completedMonths = (start: Date, d: Date): number => {
    let m = (d.getFullYear() - start.getFullYear()) * 12 + (d.getMonth() - start.getMonth());
    if (d.getDate() < start.getDate()) m--;
    return m;
};

/** "3 years 4 months" of service on date d (or "Not started"). */
export const formatService = (startIso: string, d: Date): string => {
    const start = parseIsoLocal(startIso);
    if (d < start) return 'Not started';
    const months = completedMonths(start, d);
    const y = Math.floor(months / 12);
    const m = months % 12;
    const parts = [];
    if (y) parts.push(`${y} yr${y === 1 ? '' : 's'}`);
    if (m || !y) parts.push(`${m} mo`);
    return parts.join(' ');
};

// ---------- tier labels ----------

const sortedAnnual = (tiers: AnnualTier[]) => [...tiers].sort((a, b) => a.minYears - b.minYears);
const sortedSick = (tiers: SickTier[]) => [...tiers].sort((a, b) => a.minMonths - b.minMonths);

const yearsLabel = (y: number) => `${y} year${y === 1 ? '' : 's'}`;
export const monthsLabel = (m: number) => (m % 12 === 0 && m > 0 ? yearsLabel(m / 12) : `${m} month${m === 1 ? '' : 's'}`);

export const annualTierLabel = (tiers: AnnualTier[], i: number): string => {
    const s = sortedAnnual(tiers);
    const next = s[i + 1];
    if (!next) return s[i].minYears === 0 ? 'Any length of service' : `${yearsLabel(s[i].minYears)} or more`;
    if (s[i].minYears === 0) return `Less than ${yearsLabel(next.minYears)}`;
    return `${s[i].minYears} to ${yearsLabel(next.minYears)}`;
};

export const sickTierLabel = (tiers: SickTier[], i: number): string => {
    const s = sortedSick(tiers);
    const next = s[i + 1];
    if (!next) return s[i].minMonths === 0 ? 'Any length of service' : `More than ${monthsLabel(s[i].minMonths)}`;
    if (s[i].minMonths === 0) return `Under ${monthsLabel(next.minMonths)}`;
    return `${monthsLabel(s[i].minMonths)} to ${monthsLabel(next.minMonths)}`;
};

/** 15 → "0.5 month (15 days)", treating a month as 30 days as in Article 40. */
export const daysAsMonths = (days: number): string => {
    if (days === 0) return '0 days';
    const months = days / 30;
    const m = Number.isInteger(months * 2) ? `${months} month${months <= 1 ? '' : 's'}` : null;
    return m ? `${m} (${days} days)` : `${days} days`;
};

// ---------- annual leave ----------

const annualRateAt = (tiers: AnnualTier[], years: number): number => {
    let rate = 0;
    for (const t of sortedAnnual(tiers)) if (years >= t.minYears) rate = t.days;
    return rate;
};

export interface EntitlementSegment { from: string; to: string; rate: number }

export interface Entitlement {
    days: number;
    /** Periods of the year at each yearly rate (a tier change splits the year at the anniversary). */
    segments: EntitlementSegment[];
    prorated: boolean;
    notStarted: boolean;
}

/**
 * Annual leave earned in a calendar year: each employed day earns rate / days-in-year, where
 * the rate comes from completed years of service on that day. Employment runs from the start
 * date to the leaving date (inclusive). Rounded to the nearest half day.
 */
export const annualEntitlement = (startIso: string, year: number, rules: LeaveRules, endIso: string | null = null): Entitlement => {
    const start = parseIsoLocal(startIso);
    const jan1 = new Date(year, 0, 1);
    const dec31 = new Date(year, 11, 31);
    const end = endIso ? parseIsoLocal(endIso) : null;
    const last = end && end < dec31 ? end : dec31;
    if (start > dec31 || (end && end < jan1)) return { days: 0, segments: [], prorated: false, notStarted: start > dec31 };

    const daysInYear = Math.round((new Date(year + 1, 0, 1).getTime() - jan1.getTime()) / 86_400_000);
    const segments: EntitlementSegment[] = [];
    let total = 0;
    const d = new Date(Math.max(jan1.getTime(), start.getTime()));
    while (d <= last) {
        const rate = annualRateAt(rules.annualTiers, completedYears(start, d));
        total += rate / daysInYear;
        const iso = toIsoDate(d);
        const lastSeg = segments[segments.length - 1];
        if (lastSeg && lastSeg.rate === rate) lastSeg.to = iso;
        else segments.push({ from: iso, to: iso, rate });
        d.setDate(d.getDate() + 1);
    }
    return { days: roundHalf(total), segments, prorated: segments.length > 1 || start > jan1 || last < dec31, notStarted: false };
};

export interface YearBalance {
    year: number;
    entitlement: Entitlement;
    carriedIn: number;
    /** carriedIn is the opening balance entered when tracking started. */
    openingBalance: boolean;
    /** Exception that set carriedIn (recorded on the previous year). */
    carriedInOverride: CarryoverOverride | null;
    /** Annual leave with dates. */
    taken: number;
    /** Annual leave booked without dates yet. */
    booked: number;
    remaining: number;
    /** What the cap rule would carry into next year. */
    carryOutDefault: number;
    /** What actually carries: the frozen value if the year is closed, else the exception, else the default. */
    carryOut: number;
    carryOutOverride: CarryoverOverride | null;
    /** The year is closed: these figures are the stored snapshot, not recalculated. */
    closed: boolean;
    /** The member left during this year; remaining is what is owed (or owing) on leaving. */
    leftThisYear: boolean;
}

/** First year whose balance this system tracks for a member. */
export const firstTrackedYear = (member: TeamMember): number =>
    Math.max(parseIsoLocal(member.startDate).getFullYear(), member.trackingFromYear ?? 0);

/** Why a member has no balance in a year, or null if they do. */
export const noBalanceReason = (member: TeamMember, year: number): string | null => {
    if (parseIsoLocal(member.startDate).getFullYear() > year) return `Not started in ${year}`;
    if (member.endDate && parseIsoLocal(member.endDate).getFullYear() < year) return `Left on ${member.endDate}`;
    if (firstTrackedYear(member) > year) return `Tracked from ${firstTrackedYear(member)}`;
    return null;
};

/**
 * Year-by-year annual leave balances from the first tracked year to toYear (or the year
 * they left). The first year starts from the opening balance, if one was entered.
 * Default carry-over: unused days up to the cap; a deficit carries in full.
 * Closed years use their stored snapshot instead of being recalculated.
 */
export const annualBalances = (
    member: TeamMember,
    entries: TimeOffEntry[],
    overrides: CarryoverOverride[],
    cap: number,
    rules: LeaveRules,
    toYear: number,
    closures: YearClosure[] = [],
): YearBalance[] => {
    const firstYear = firstTrackedYear(member);
    const endYear = member.endDate ? parseIsoLocal(member.endDate).getFullYear() : Infinity;
    const lastYear = Math.min(toYear, endYear);
    const opening = member.trackingFromYear !== null && member.trackingFromYear === firstYear;
    const mine = entries.filter(e => e.member === member.name && e.type === ANNUAL_LEAVE_TYPE);
    const myOverrides = overrides.filter(o => o.member === member.name);
    const result: YearBalance[] = [];
    let carriedIn = opening ? member.openingDays : 0;
    let carriedInOverride: CarryoverOverride | null = null;

    for (let y = firstYear; y <= lastYear; y++) {
        const frozen = closures.find(c => c.year === y)?.rows.find(r => r.member === member.name);
        const carryOutOverride = myOverrides.find(o => o.year === y) || null;
        const common = { year: y, openingBalance: opening && y === firstYear, carriedInOverride, carryOutOverride, leftThisYear: y === endYear };
        let row: YearBalance;
        if (frozen) {
            row = {
                ...common,
                entitlement: { days: frozen.entitlement, segments: [], prorated: false, notStarted: false },
                carriedIn: frozen.carriedIn,
                taken: frozen.taken,
                booked: frozen.booked,
                remaining: frozen.remaining,
                carryOutDefault: frozen.carryOut,
                carryOut: frozen.carryOut,
                closed: true,
            };
        } else {
            const entitlement = annualEntitlement(member.startDate, y, rules, member.endDate);
            const yearEntries = mine.filter(e => e.year === y);
            const taken = yearEntries.filter(e => e.startDate).reduce((s, e) => s + e.days, 0);
            const booked = yearEntries.filter(e => !e.startDate).reduce((s, e) => s + e.days, 0);
            const remaining = entitlement.days + carriedIn - taken - booked;
            const carryOutDefault = remaining < 0 ? remaining : Math.min(cap, remaining);
            row = {
                ...common,
                entitlement,
                carriedIn,
                taken,
                booked,
                remaining,
                carryOutDefault,
                carryOut: carryOutOverride ? carryOutOverride.days : carryOutDefault,
                closed: false,
            };
        }
        result.push(row);
        carriedIn = row.carryOut;
        carriedInOverride = carryOutOverride;
    }
    return result;
};

// ---------- sick leave ----------

export const sickTierIndexAt = (tiers: SickTier[], startIso: string, date: Date): number => {
    const months = completedMonths(parseIsoLocal(startIso), date);
    const s = sortedSick(tiers);
    let idx = 0;
    s.forEach((t, i) => { if (months >= t.minMonths) idx = i; });
    return idx;
};

export interface SickAllocation {
    entry: TimeOffEntry;
    tierIndex: number;
    fullPay: number;
    halfPay: number;
    unpaid: number;
}

export interface SickSummary {
    total: number;
    fullPay: number;
    halfPay: number;
    unpaid: number;
    allocations: SickAllocation[];
    /** Tier and remaining coverage as of the end of the year (or today for the current year). */
    currentTierIndex: number;
    fullPayRemaining: number;
    halfPayRemaining: number;
    missingReports: number;
}

/**
 * Splits a member's sick leave in one calendar year into full pay, half pay and unpaid.
 * Entries are applied in date order; each uses the tier for the service on its start date,
 * and the yearly allowances are shared across all entries of the year.
 */
export const sickLeaveSummary = (startIso: string, entries: TimeOffEntry[], year: number, rules: LeaveRules): SickSummary => {
    const tiers = sortedSick(rules.sickTiers);
    const sick = entries
        .filter(e => e.type === SICK_TYPE && e.year === year && e.startDate)
        .sort((a, b) => a.startDate!.localeCompare(b.startDate!) || a.id - b.id);

    let usedFull = 0;
    let usedHalf = 0;
    const allocations = sick.map(entry => {
        const tierIndex = sickTierIndexAt(tiers, startIso, parseIsoLocal(entry.startDate!));
        const tier = tiers[tierIndex];
        const fullPay = Math.max(0, Math.min(entry.days, tier.fullPayDays - usedFull));
        const halfPay = Math.max(0, Math.min(entry.days - fullPay, tier.halfPayDays - usedHalf));
        usedFull += fullPay;
        usedHalf += halfPay;
        return { entry, tierIndex, fullPay, halfPay, unpaid: entry.days - fullPay - halfPay };
    });

    const today = new Date();
    const ref = year < today.getFullYear() ? new Date(year, 11, 31) : year === today.getFullYear() ? today : new Date(year, 0, 1);
    const currentTierIndex = sickTierIndexAt(tiers, startIso, ref);
    const current = tiers[currentTierIndex];

    return {
        total: allocations.reduce((s, a) => s + a.entry.days, 0),
        fullPay: usedFull,
        halfPay: usedHalf,
        unpaid: allocations.reduce((s, a) => s + a.unpaid, 0),
        allocations,
        currentTierIndex,
        fullPayRemaining: Math.max(0, current.fullPayDays - usedFull),
        halfPayRemaining: Math.max(0, current.halfPayDays - usedHalf),
        missingReports: sick.filter(e => !e.medicalReport).length,
    };
};
