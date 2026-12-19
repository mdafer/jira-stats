import type { ClosureRow, LeaveRules, Policy, TeamMember, TimeOffData } from '../../services/timeOffService';
import { annualBalances, rulesForPolicy, sickLeaveSummary, type SickSummary, type YearBalance } from '../../utils/leavePolicy';
import { parseIsoLocal, type HolidayDay } from '../../utils/timeOffUtils';

/** What every Time Off panel gets from the shell. */
export interface TimeOffCtx {
    data: TimeOffData;
    year: number;
    setYear: (y: number) => void;
    yearOptions: number[];
    workDays: number[];
    /** Admin / HR: can change time-off data. Members only read their own. */
    canEdit: boolean;
    /** Re-fetches all data and the log after a change. */
    reload: () => Promise<void>;
    membersByName: Map<string, TeamMember>;
    /** Every public holiday by date, recurring ones repeated each year. */
    holidays: readonly HolidayDay[];
    /** Public holiday dates (yyyy-mm-dd), excluded when pre-filling working days. */
    holidaySet: ReadonlySet<string>;
    isClosed: (year: number) => boolean;
    /** Tell the rest of the app the holidays changed (Jira working-day figures use them). */
    onHolidaysChanged?: () => void;
    /** Admins only: saves the work week, which sets the weekend. Resolves to an error message, or null when saved. */
    updateWorkDays?: (days: number[]) => Promise<string | null>;
}

export const memberRules = (data: TimeOffData, member: TeamMember): { policy: Policy; rules: LeaveRules } => ({
    policy: member.policy,
    rules: rulesForPolicy(member.policy, data.lebaneseRules, data.settings.customRules),
});

/** Employed at some point during the year. */
export const employedIn = (member: TeamMember, year: number) =>
    parseIsoLocal(member.startDate).getFullYear() <= year && (!member.endDate || parseIsoLocal(member.endDate).getFullYear() >= year);

export interface MemberBalanceRow {
    member: TeamMember;
    rules: LeaveRules;
    /** null when the member has no tracked balance that year (see noBalanceReason). */
    balance: YearBalance | null;
}

/** Annual leave balance for every member in the given year. */
export const computeBalanceRows = (data: TimeOffData, year: number): MemberBalanceRow[] =>
    data.members.map(member => {
        const { rules } = memberRules(data, member);
        const all = annualBalances(member, data.entries, data.carryovers, data.settings.carryoverCap, rules, year, data.closures);
        return { member, rules, balance: all.find(b => b.year === year) || null };
    });

/** The figures stored when a year is closed. */
export const closureRowsFor = (data: TimeOffData, year: number): ClosureRow[] =>
    computeBalanceRows(data, year)
        .filter(r => r.balance)
        .map(({ member, balance: b }) => ({
            member: member.name,
            entitlement: b!.entitlement.days,
            carriedIn: b!.carriedIn,
            taken: b!.taken,
            booked: b!.booked,
            remaining: b!.remaining,
            carryOut: b!.carryOut,
        }));

export interface MemberSickRow {
    member: TeamMember;
    rules: LeaveRules;
    summary: SickSummary;
}

/** Sick-leave pay coverage for every member employed during the year. */
export const computeSickRows = (data: TimeOffData, year: number): MemberSickRow[] =>
    data.members.filter(m => employedIn(m, year)).map(member => {
        const { rules } = memberRules(data, member);
        const mine = data.entries.filter(e => e.member === member.name);
        return { member, rules, summary: sickLeaveSummary(member.startDate, mine, year, rules) };
    });
