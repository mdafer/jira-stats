import { api } from './http';

export interface TimeOffEntry {
    id: number;
    member: string;
    year: number;
    type: string;
    /** ISO yyyy-mm-dd; null when exact dates are not known yet. */
    startDate: string | null;
    endDate: string | null;
    days: number;
    note: string;
    /** Sick leave only. */
    medicalReport: boolean;
    medicalReportRef: string;
    createdAt: number;
    updatedAt: number;
}
export type TimeOffInput = Omit<TimeOffEntry, 'id' | 'createdAt' | 'updatedAt'>;

export type Policy = 'lebanese' | 'custom';

export interface TeamMember {
    id: number;
    name: string;
    startDate: string;
    /** Last working day, if they left. */
    endDate: string | null;
    policy: Policy;
    /** First year balances are tracked in this system (go-live); null = from the start date. */
    trackingFromYear: number | null;
    /** Days carried into trackingFromYear from before the system existed. */
    openingDays: number;
    createdAt: number;
    updatedAt: number;
}
export type TeamMemberInput = Pick<TeamMember, 'name' | 'startDate' | 'endDate' | 'policy' | 'trackingFromYear' | 'openingDays'>;

export interface CarryoverOverride {
    id: number;
    member: string;
    /** Days carried from this year into year + 1. */
    year: number;
    days: number;
    note: string;
    createdAt: number;
    updatedAt: number;
}
export type CarryoverInput = Pick<CarryoverOverride, 'member' | 'year' | 'days' | 'note'>;

/** A tier applies once completed service reaches minYears / minMonths. */
export interface AnnualTier { minYears: number; days: number }
export interface SickTier { minMonths: number; fullPayDays: number; halfPayDays: number }
export interface LeaveRules { annualTiers: AnnualTier[]; sickTiers: SickTier[] }
/**
 * A public holiday. A one-time holiday applies on its date only. A recurring one applies on the same
 * day every year from the year of its date, up to untilYear when it was stopped.
 */
export interface PublicHoliday { date: string; name: string; recurring?: boolean; untilYear?: number }

export interface LeaveSettings {
    carryoverCap: number;
    customRules: LeaveRules;
    publicHolidays: PublicHoliday[];
}

/** Frozen annual-leave figures for one member in a closed year. */
export interface ClosureRow {
    member: string;
    entitlement: number;
    carriedIn: number;
    taken: number;
    booked: number;
    remaining: number;
    carryOut: number;
}
export interface YearClosure {
    year: number;
    rows: ClosureRow[];
    closedBy: string;
    closedAt: number;
}

export type LogEntity = 'entry' | 'member' | 'carryover' | 'setting' | 'closure' | 'user';

export interface TimeOffLogEntry {
    id: number;
    entity: LogEntity;
    entityId: number;
    action: 'create' | 'update' | 'delete';
    changedBy: string;
    changedAt: number;
    // Shape depends on entity (TimeOffEntry, TeamMember, CarryoverOverride, { key, value }, …).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    before: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    after: any;
}

export interface TimeOffData {
    entries: TimeOffEntry[];
    members: TeamMember[];
    carryovers: CarryoverOverride[];
    closures: YearClosure[];
    settings: LeaveSettings;
    lebaneseRules: LeaveRules;
    types: string[];
    /** People in the Jira data (admin and HR only), to add as members. */
    jiraPeople?: JiraPerson[];
}

export interface JiraPerson {
    name: string;
    /** Latest date seen on any of their tasks (YYYY-MM-DD), or null if none. */
    lastActive: string | null;
}

export const timeOffApi = {
    load: (): Promise<TimeOffData> => api('GET', '/time-off'),
    log: (year: number): Promise<{ log: TimeOffLogEntry[] }> => api('GET', `/time-off/log?year=${year}`),

    createEntry: (input: TimeOffInput) => api('POST', '/time-off/entries', input),
    updateEntry: (id: number, input: TimeOffInput) => api('PUT', `/time-off/entries/${id}`, input),
    /** Time off running into the next year: one part per year, saved together (id = entry being edited). */
    saveSplitEntries: (id: number | null, parts: TimeOffInput[]) => api('POST', '/time-off/entries/split', { id, parts }),
    deleteEntry: (id: number) => api('DELETE', `/time-off/entries/${id}`),

    createMember: (input: TeamMemberInput) => api('POST', '/time-off/members', input),
    updateMember: (id: number, input: TeamMemberInput) => api('PUT', `/time-off/members/${id}`, input),
    deleteMember: (id: number) => api('DELETE', `/time-off/members/${id}`),

    upsertCarryover: (input: CarryoverInput) => api('PUT', '/time-off/carryovers', input),
    deleteCarryover: (id: number) => api('DELETE', `/time-off/carryovers/${id}`),

    closeYear: (year: number, rows: ClosureRow[]) => api('POST', '/time-off/closures', { year, rows }),
    reopenYear: (year: number) => api('DELETE', `/time-off/closures/${year}`),

    updateSettings: (patch: Partial<LeaveSettings>) => api('PUT', '/time-off/settings', patch),
};
