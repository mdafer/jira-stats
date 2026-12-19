import { getAppDb, inTransaction, writeAudit } from './appDb.js';
import { bool, json, num, numOrNull, str, strOrNull, type Row } from './row.js';

export const TIME_OFF_TYPES = ['Annual Leave', 'Sick', 'Personal', 'Public Holiday', 'Other'] as const;
export const POLICIES = ['lebanese', 'custom'] as const;
export type Policy = typeof POLICIES[number];

// ---------- types ----------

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
    /** Sick leave only: whether a medical report was provided, and its reference. */
    medicalReport: boolean;
    medicalReportRef: string;
    createdAt: number;
    updatedAt: number;
}
export type TimeOffInput = Omit<TimeOffEntry, 'id' | 'createdAt' | 'updatedAt'>;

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

export interface AuditEntry {
    id: number;
    entity: LogEntity;
    entityId: number;
    action: 'create' | 'update' | 'delete';
    changedBy: string;
    changedAt: number;
    // JSON snapshot of the changed record (shape depends on entity).
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
}

/** Lebanese Labour Law; the custom rule set starts as a copy of these. */
export const LEBANESE_RULES: LeaveRules = {
    annualTiers: [
        { minYears: 0, days: 15 },
        { minYears: 5, days: 17 },
        { minYears: 10, days: 19 },
        { minYears: 15, days: 21 },
    ],
    sickTiers: [
        { minMonths: 0, fullPayDays: 0, halfPayDays: 0 },
        { minMonths: 3, fullPayDays: 15, halfPayDays: 15 },
        { minMonths: 24, fullPayDays: 30, halfPayDays: 30 },
        { minMonths: 48, fullPayDays: 45, halfPayDays: 45 },
        { minMonths: 72, fullPayDays: 60, halfPayDays: 60 },
        { minMonths: 120, fullPayDays: 75, halfPayDays: 75 },
    ],
};
export const DEFAULT_CARRYOVER_CAP = 5;

export class TimeOffError extends Error {
    constructor(message: string, public status = 400) { super(message); }
}

const db = () => getAppDb();

// ---------- time-off entries ----------

const rowToEntry = (row: Row): TimeOffEntry => ({
    id: num(row.id),
    member: str(row.member),
    year: num(row.year),
    type: str(row.type),
    startDate: strOrNull(row.start_date),
    endDate: strOrNull(row.end_date),
    days: num(row.days),
    note: str(row.note),
    medicalReport: bool(row.medical_report),
    medicalReportRef: str(row.medical_report_ref),
    createdAt: num(row.created_at),
    updatedAt: num(row.updated_at),
});

export const getEntry = (id: number): TimeOffEntry | null => {
    const row = db().prepare('SELECT * FROM time_off WHERE id = ? AND deleted_at IS NULL').get(id);
    return row ? rowToEntry(row) : null;
};

/** All live entries, or one member's. The client needs every year to compute carry-over chains. */
export const listEntries = (member?: string): TimeOffEntry[] => {
    const order = 'ORDER BY year, member, start_date IS NULL, start_date, id';
    const rows = member === undefined
        ? db().prepare(`SELECT * FROM time_off WHERE deleted_at IS NULL ${order}`).all()
        : db().prepare(`SELECT * FROM time_off WHERE deleted_at IS NULL AND member = ? ${order}`).all(member);
    return rows.map(rowToEntry);
};

const isHalfDaySingle = (e: { startDate: string | null; endDate: string | null; days: number }) =>
    !!e.startDate && e.startDate === e.endDate && e.days <= 0.5;

/**
 * Checks an entry against stored data: the member must exist and be employed on those dates,
 * the year must be open, and it must not overlap another dated entry of theirs (two half
 * days on the same date are allowed).
 */
const checkEntry = (input: TimeOffInput, excludeId: number | null) => {
    const member = getMemberByName(input.member);
    if (!member) throw new TimeOffError(`"${input.member}" is not a team member. Add them under Members first.`);
    if (isYearClosed(input.year)) throw new TimeOffError(`${input.year} is closed. Reopen it to make changes.`, 409);

    const first = input.startDate ?? `${input.year}-12-31`;
    const last = input.endDate ?? `${input.year}-01-01`;
    if (first < member.startDate) throw new TimeOffError(`${member.name} only started on ${member.startDate}`);
    if (member.endDate && last > member.endDate) throw new TimeOffError(`${member.name} left on ${member.endDate}`);

    if (input.startDate && input.endDate) {
        const span = Math.round((Date.parse(input.endDate) - Date.parse(input.startDate)) / 86_400_000) + 1;
        if (input.days > span) throw new TimeOffError(`${input.days} days don't fit in ${span} calendar day${span === 1 ? '' : 's'}`);

        const clashes = listEntries(input.member).filter(e =>
            e.id !== excludeId && e.startDate && e.endDate && e.startDate <= input.endDate! && e.endDate >= input.startDate!);
        const halfDayPair = isHalfDaySingle(input) && clashes.every(c => isHalfDaySingle(c) && c.startDate === input.startDate)
            && clashes.reduce((s, c) => s + c.days, input.days) <= 1;
        if (clashes.length && !halfDayPair) {
            const c = clashes[0];
            throw new TimeOffError(`Overlaps ${c.type.toLowerCase()} on ${c.startDate === c.endDate ? c.startDate : `${c.startDate} – ${c.endDate}`}. Edit that entry instead.`, 409);
        }
    }
};

export const createEntry = (input: TimeOffInput, changedBy: string): TimeOffEntry =>
    inTransaction(() => {
        checkEntry(input, null);
        const now = Date.now();
        const result = db().prepare(`
            INSERT INTO time_off (member, year, type, start_date, end_date, days, note, medical_report, medical_report_ref, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(input.member, input.year, input.type, input.startDate, input.endDate, input.days, input.note,
            input.medicalReport ? 1 : 0, input.medicalReportRef, now, now);
        const entry = getEntry(Number(result.lastInsertRowid))!;
        writeAudit('entry', entry.id, 'create', changedBy, null, entry);
        return entry;
    });

export const updateEntry = (id: number, input: TimeOffInput, changedBy: string): TimeOffEntry =>
    inTransaction(() => {
        const before = getEntry(id);
        if (!before) throw new TimeOffError('Time-off entry not found', 404);
        if (isYearClosed(before.year)) throw new TimeOffError(`${before.year} is closed. Reopen it to make changes.`, 409);
        checkEntry(input, id);
        db().prepare(`
            UPDATE time_off
            SET member = ?, year = ?, type = ?, start_date = ?, end_date = ?, days = ?, note = ?,
                medical_report = ?, medical_report_ref = ?, updated_at = ?
            WHERE id = ?
        `).run(input.member, input.year, input.type, input.startDate, input.endDate, input.days, input.note,
            input.medicalReport ? 1 : 0, input.medicalReportRef, Date.now(), id);
        const after = getEntry(id)!;
        writeAudit('entry', id, 'update', changedBy, before, after);
        return after;
    });

/**
 * Time off that runs into the next year, saved as one entry per year, all or nothing. With an id,
 * that entry becomes the first part and the others are added.
 */
export const saveSplitEntries = (id: number | null, parts: TimeOffInput[], changedBy: string): TimeOffEntry[] =>
    inTransaction(() => [
        id === null ? createEntry(parts[0], changedBy) : updateEntry(id, parts[0], changedBy),
        ...parts.slice(1).map(p => createEntry(p, changedBy)),
    ]);

/** Soft delete: the row is kept so the log can always show what was removed. */
export const deleteEntry = (id: number, changedBy: string) =>
    inTransaction(() => {
        const before = getEntry(id);
        if (!before) throw new TimeOffError('Time-off entry not found', 404);
        if (isYearClosed(before.year)) throw new TimeOffError(`${before.year} is closed. Reopen it to make changes.`, 409);
        db().prepare('UPDATE time_off SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
        writeAudit('entry', id, 'delete', changedBy, before, null);
    });

// ---------- team members ----------

const rowToMember = (row: Row): TeamMember => ({
    id: num(row.id),
    name: str(row.name),
    startDate: str(row.start_date),
    endDate: strOrNull(row.end_date),
    policy: row.policy === 'custom' ? 'custom' : 'lebanese',
    trackingFromYear: numOrNull(row.tracking_from_year),
    openingDays: num(row.opening_days),
    createdAt: num(row.created_at),
    updatedAt: num(row.updated_at),
});

export const getMember = (id: number): TeamMember | null => {
    const row = db().prepare('SELECT * FROM team_members WHERE id = ? AND deleted_at IS NULL').get(id);
    return row ? rowToMember(row) : null;
};

export const getMemberByName = (name: string): TeamMember | null => {
    const row = db().prepare('SELECT * FROM team_members WHERE name = ? AND deleted_at IS NULL').get(name);
    return row ? rowToMember(row) : null;
};

export const listMembers = (): TeamMember[] =>
    db().prepare('SELECT * FROM team_members WHERE deleted_at IS NULL ORDER BY name').all().map(rowToMember);

const memberNameTaken = (name: string, exceptId?: number): boolean =>
    !!db().prepare('SELECT 1 FROM team_members WHERE name = ? AND deleted_at IS NULL AND id != ?').get(name, exceptId ?? -1);

/** Dated entries outside the employment period would silently drop out of the balances. */
const checkEmploymentCoversEntries = (name: string, startDate: string, endDate: string | null) => {
    const outside = listEntries(name).find(e =>
        (e.startDate ?? `${e.year}-12-31`) < startDate || (endDate && (e.endDate ?? `${e.year}-01-01`) > endDate));
    if (outside) {
        throw new TimeOffError(`${name} has time off on ${outside.startDate ?? `(${outside.year}, dates TBD)`} outside these employment dates. Move or delete it first.`);
    }
};

export const createMember = (input: TeamMemberInput, changedBy: string): TeamMember =>
    inTransaction(() => {
        if (memberNameTaken(input.name)) throw new TimeOffError(`A member named "${input.name}" already exists`, 409);
        checkEmploymentCoversEntries(input.name, input.startDate, input.endDate);
        const now = Date.now();
        const result = db().prepare(`
            INSERT INTO team_members (name, start_date, end_date, policy, tracking_from_year, opening_days, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(input.name, input.startDate, input.endDate, input.policy, input.trackingFromYear, input.openingDays, now, now);
        const member = getMember(Number(result.lastInsertRowid))!;
        writeAudit('member', member.id, 'create', changedBy, null, member);
        return member;
    });

/** Renaming a member also renames their time-off entries, carry-over exceptions and closed-year rows. */
export const updateMember = (id: number, input: TeamMemberInput, changedBy: string): TeamMember =>
    inTransaction(() => {
        const before = getMember(id);
        if (!before) throw new TimeOffError('Member not found', 404);
        if (input.name !== before.name && memberNameTaken(input.name, id)) {
            throw new TimeOffError(`A member named "${input.name}" already exists`, 409);
        }
        checkEmploymentCoversEntries(before.name, input.startDate, input.endDate);
        db().prepare(`
            UPDATE team_members
            SET name = ?, start_date = ?, end_date = ?, policy = ?, tracking_from_year = ?, opening_days = ?, updated_at = ?
            WHERE id = ?
        `).run(input.name, input.startDate, input.endDate, input.policy, input.trackingFromYear, input.openingDays, Date.now(), id);
        if (input.name !== before.name) {
            db().prepare('UPDATE time_off SET member = ? WHERE member = ?').run(input.name, before.name);
            db().prepare('UPDATE carryover_overrides SET member = ? WHERE member = ?').run(input.name, before.name);
            for (const c of listClosures()) {
                if (!c.rows.some(r => r.member === before.name)) continue;
                const rows = c.rows.map(r => (r.member === before.name ? { ...r, member: input.name } : r));
                db().prepare('UPDATE year_closures SET snapshot = ? WHERE year = ?').run(JSON.stringify(rows), c.year);
            }
        }
        const after = getMember(id)!;
        writeAudit('member', id, 'update', changedBy, before, after);
        return after;
    });

/** Soft delete. Their time-off entries are kept; linked user accounts lose the link. */
export const deleteMember = (id: number, changedBy: string) =>
    inTransaction(() => {
        const before = getMember(id);
        if (!before) throw new TimeOffError('Member not found', 404);
        db().prepare('UPDATE team_members SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
        db().prepare('UPDATE users SET member_id = NULL WHERE member_id = ?').run(id);
        writeAudit('member', id, 'delete', changedBy, before, null);
    });

// ---------- carry-over exceptions ----------

const rowToCarryover = (row: Row): CarryoverOverride => ({
    id: num(row.id),
    member: str(row.member),
    year: num(row.year),
    days: num(row.days),
    note: str(row.note),
    createdAt: num(row.created_at),
    updatedAt: num(row.updated_at),
});

const getCarryover = (id: number): CarryoverOverride | null => {
    const row = db().prepare('SELECT * FROM carryover_overrides WHERE id = ? AND deleted_at IS NULL').get(id);
    return row ? rowToCarryover(row) : null;
};

export const listCarryovers = (member?: string): CarryoverOverride[] =>
    (member === undefined
        ? db().prepare('SELECT * FROM carryover_overrides WHERE deleted_at IS NULL ORDER BY year, member').all()
        : db().prepare('SELECT * FROM carryover_overrides WHERE deleted_at IS NULL AND member = ? ORDER BY year').all(member)
    ).map(rowToCarryover);

/** One exception per member per year: creates it, or updates the existing one. */
export const upsertCarryover = (input: CarryoverInput, changedBy: string): CarryoverOverride =>
    inTransaction(() => {
        if (!getMemberByName(input.member)) throw new TimeOffError(`"${input.member}" is not a team member`);
        if (isYearClosed(input.year)) throw new TimeOffError(`${input.year} is closed. Reopen it to change its carry-over.`, 409);
        const existing = db().prepare('SELECT * FROM carryover_overrides WHERE member = ? AND year = ? AND deleted_at IS NULL')
            .get(input.member, input.year);
        const now = Date.now();
        if (existing) {
            const before = rowToCarryover(existing);
            db().prepare('UPDATE carryover_overrides SET days = ?, note = ?, updated_at = ? WHERE id = ?').run(input.days, input.note, now, before.id);
            const after = getCarryover(before.id)!;
            writeAudit('carryover', before.id, 'update', changedBy, before, after);
            return after;
        }
        const result = db().prepare('INSERT INTO carryover_overrides (member, year, days, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(input.member, input.year, input.days, input.note, now, now);
        const created = getCarryover(Number(result.lastInsertRowid))!;
        writeAudit('carryover', created.id, 'create', changedBy, null, created);
        return created;
    });

export const deleteCarryover = (id: number, changedBy: string) =>
    inTransaction(() => {
        const before = getCarryover(id);
        if (!before) throw new TimeOffError('Carry-over exception not found', 404);
        if (isYearClosed(before.year)) throw new TimeOffError(`${before.year} is closed. Reopen it to change its carry-over.`, 409);
        db().prepare('UPDATE carryover_overrides SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
        writeAudit('carryover', id, 'delete', changedBy, before, null);
    });

// ---------- year closing ----------

export const isYearClosed = (year: number): boolean => !!db().prepare('SELECT 1 FROM year_closures WHERE year = ?').get(year);

const latestClosedYear = (): number | null => numOrNull(db().prepare('SELECT MAX(year) AS y FROM year_closures').get()?.y);

export const listClosures = (): YearClosure[] =>
    db().prepare('SELECT * FROM year_closures ORDER BY year').all().map(r => ({
        year: num(r.year),
        rows: json<ClosureRow[]>(r.snapshot, []),
        closedBy: str(r.closed_by),
        closedAt: num(r.closed_at),
    }));

/**
 * Freezes a year: its balances (computed by the client from the same rules shown on screen)
 * are stored and from then on used instead of being recalculated, so later rule or policy
 * changes only affect open years.
 */
export const closeYear = (year: number, rows: ClosureRow[], changedBy: string): YearClosure =>
    inTransaction(() => {
        if (year >= new Date().getFullYear()) throw new TimeOffError('Only past years can be closed');
        if (isYearClosed(year)) throw new TimeOffError(`${year} is already closed`, 409);
        // Closed years form one unbroken run, so each closed year's carry-in matches the year before it.
        const latest = latestClosedYear();
        if (latest !== null && year !== latest + 1) {
            throw new TimeOffError(year < latest
                ? `${year} is before ${latest}, which is already closed. Reopen later years first.`
                : `Close ${latest + 1} first — years are closed in order.`, 409);
        }
        const now = Date.now();
        db().prepare('INSERT INTO year_closures (year, snapshot, closed_by, closed_at) VALUES (?, ?, ?, ?)').run(year, JSON.stringify(rows), changedBy, now);
        const closure = { year, rows, closedBy: changedBy, closedAt: now };
        writeAudit('closure', year, 'create', changedBy, null, closure);
        return closure;
    });

export const reopenYear = (year: number, changedBy: string) =>
    inTransaction(() => {
        const closure = listClosures().find(c => c.year === year);
        if (!closure) throw new TimeOffError(`${year} is not closed`, 404);
        const latest = latestClosedYear();
        if (latest !== null && latest > year) throw new TimeOffError(`Reopen ${latest} first — years are reopened newest first.`, 409);
        db().prepare('DELETE FROM year_closures WHERE year = ?').run(year);
        writeAudit('closure', year, 'delete', changedBy, closure, null);
    });

// ---------- settings ----------

const readSetting = (key: string): string | null => {
    const row = db().prepare('SELECT value FROM leave_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? row.value : null;
};

const readJson = <T>(key: string, fallback: T): T => {
    const raw = readSetting(key);
    if (!raw) return fallback;
    try { return JSON.parse(raw) as T; } catch { return fallback; }
};

export const getSettings = (): LeaveSettings => {
    const capRaw = readSetting('carryover_cap');
    return {
        carryoverCap: capRaw !== null && Number.isFinite(Number(capRaw)) ? Number(capRaw) : DEFAULT_CARRYOVER_CAP,
        customRules: readJson('custom_rules', LEBANESE_RULES),
        publicHolidays: readJson<PublicHoliday[]>('public_holidays', []),
    };
};

/** Updates whichever settings are given; each changed one is logged separately. */
export const updateSettings = (patch: Partial<LeaveSettings>, changedBy: string): LeaveSettings =>
    inTransaction(() => {
        const current = getSettings();
        const upsert = db().prepare('INSERT INTO leave_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        const apply = (key: keyof LeaveSettings, dbKey: string) => {
            const next = patch[key];
            if (next === undefined || JSON.stringify(next) === JSON.stringify(current[key])) return;
            upsert.run(dbKey, typeof next === 'number' ? String(next) : JSON.stringify(next));
            writeAudit('setting', 0, 'update', changedBy, { key, value: current[key] }, { key, value: next });
        };
        apply('carryoverCap', 'carryover_cap');
        apply('customRules', 'custom_rules');
        apply('publicHolidays', 'public_holidays');
        return getSettings();
    });

// ---------- audit log ----------

const rowToAudit = (row: Row): AuditEntry => ({
    id: num(row.id),
    entity: str(row.entity) as LogEntity,
    entityId: num(row.entity_id),
    action: str(row.action) as AuditEntry['action'],
    changedBy: str(row.changed_by),
    changedAt: num(row.changed_at),
    before: json<Record<string, unknown> | null>(row.before_data, null),
    after: json<Record<string, unknown> | null>(row.after_data, null),
});

/**
 * Change log for a year: entries touching that year, carry-over exceptions out of the
 * previous year or this one, closing/reopening of that year, plus all member and rule
 * changes. Account changes only when includeUsers (admins).
 */
export const listLog = (year: number | undefined, includeUsers: boolean): AuditEntry[] => {
    const logs = db().prepare('SELECT * FROM audit_log ORDER BY changed_at DESC, id DESC').all().map(rowToAudit);
    return logs.filter(l => {
        if (l.entity === 'user') return includeUsers;
        if (year === undefined) return true;
        const years = [l.before?.year, l.after?.year];
        switch (l.entity) {
            case 'entry':
            case 'closure': return years.includes(year);
            case 'carryover': return years.includes(year) || years.includes(year - 1);
            default: return true;
        }
    });
};
