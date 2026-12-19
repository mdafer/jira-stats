import type { Request, Response } from 'express';
import * as timeOff from '../models/timeOff.js';
import type { TimeOffInput, TeamMemberInput, CarryoverInput, LeaveRules, LeaveSettings, Policy, PublicHoliday, ClosureRow } from '../models/timeOff.js';
import { actor } from '../middleware/auth.js';
import { getTasks } from '../models/database.js';

export interface JiraPerson {
    name: string;
    /** Latest date seen on any of their tasks (YYYY-MM-DD), or null if none. */
    lastActive: string | null;
}

/**
 * Everyone in the cached Jira tasks, as the dashboards count developers: the task assignee
 * or anyone who held a workflow stage. Lets HR add them as time-off members.
 */
const jiraPeople = (): JiraPerson[] => {
    const latest = new Map<string, string>();
    const see = (name: string | undefined, ...dates: (string | undefined)[]) => {
        const who = name?.trim();
        if (!who || who === 'Unassigned') return; // the sync's placeholder for "no assignee"
        const day = dates.filter((d): d is string => !!d).map(d => d.slice(0, 10)).sort().pop() || '';
        if (!latest.has(who) || day > latest.get(who)!) latest.set(who, day);
    };
    for (const t of getTasks()) {
        see(t.AssigneeName, t.Created, t.SprintEnd, ...t.Stages.map(s => s.end || s.start));
        for (const s of t.Stages) see(s.assignee, s.end, s.start);
    }
    return Array.from(latest, ([name, day]) => ({ name, lastActive: day || null }))
        .sort((a, b) => a.name.localeCompare(b.name));
};

type Parsed<T> = { error: string } | { value: T };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isValidIsoDate = (value: unknown): value is string => {
    if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

const isHalfDayStep = (n: number) => Math.round(n * 2) === n * 2;

const parseYearQuery = (req: Request): number | undefined => {
    const y = Number(req.query.year);
    return Number.isInteger(y) && y > 0 ? y : undefined;
};

const parseIntParam = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** A JSON request body as a plain object (empty if it isn't one). */
type Body = Record<string, unknown>;
const asBody = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});

const parseMemberName = (v: unknown): string | null => {
    const name = str(v);
    return name && name.length <= 100 ? name : null;
};

const validYear = (y: unknown): y is number => Number.isInteger(y) && (y as number) >= 2000 && (y as number) <= 2100;

const nonNegNumber = (v: unknown, max: number): number | null => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= max && isHalfDayStep(n) ? n : null;
};

// ---------- validation (shape only; checks against stored data live in the model) ----------

const parseEntry = (raw: unknown): Parsed<TimeOffInput> => {
    if (!raw || typeof raw !== 'object') return { error: 'Request body is required' };
    const body = asBody(raw);

    const member = parseMemberName(body.member);
    if (!member) return { error: 'Member is required' };

    const type = typeof body.type === 'string' ? body.type : '';
    if (!(timeOff.TIME_OFF_TYPES as readonly string[]).includes(type)) {
        return { error: `Type must be one of: ${timeOff.TIME_OFF_TYPES.join(', ')}` };
    }

    const note = str(body.note);
    if (note.length > 1000) return { error: 'Note must be at most 1000 characters' };

    const days = Number(body.days);
    if (!Number.isFinite(days) || days <= 0 || days > 366 || !isHalfDayStep(days)) {
        return { error: 'Days must be a positive number in half-day steps (e.g. 0.5, 1, 2.5)' };
    }

    const isSick = type === 'Sick';
    const medicalReport = isSick && body.medicalReport === true;
    const medicalReportRef = isSick ? str(body.medicalReportRef) : '';
    if (medicalReportRef.length > 200) return { error: 'Medical report reference must be at most 200 characters' };

    const hasDates = (body.startDate != null && body.startDate !== '') || (body.endDate != null && body.endDate !== '');
    let startDate: string | null = null;
    let endDate: string | null = null;
    let year: number;

    if (hasDates) {
        if (!isValidIsoDate(body.startDate) || !isValidIsoDate(body.endDate)) {
            return { error: 'Both start and end dates must be valid dates (YYYY-MM-DD)' };
        }
        startDate = body.startDate;
        endDate = body.endDate;
        if (startDate > endDate) return { error: 'Start date must be on or before end date' };
        if (startDate.slice(0, 4) !== endDate.slice(0, 4)) {
            return { error: 'A time-off entry cannot span two years; split it into one entry per year' };
        }
        year = Number(startDate.slice(0, 4));
    } else {
        if (isSick) return { error: 'Sick leave needs exact dates (pay coverage depends on when it was taken)' };
        year = Number(body.year);
        if (!validYear(year)) return { error: 'Year is required when exact dates are unknown' };
    }

    return { value: { member, year, type, startDate, endDate, days, note, medicalReport, medicalReportRef } };
};

const parseMember = (raw: unknown): Parsed<TeamMemberInput> => {
    const body = asBody(raw);
    const name = parseMemberName(body.name);
    if (!name) return { error: 'Name is required (max 100 characters)' };
    const startDate = body.startDate;
    if (!isValidIsoDate(startDate)) return { error: 'Start date is required (YYYY-MM-DD)' };
    const rawEnd = body.endDate || null;
    if (rawEnd !== null && !isValidIsoDate(rawEnd)) return { error: 'Leaving date must be a valid date' };
    const endDate = rawEnd as string | null;
    if (endDate !== null && endDate < startDate) return { error: 'Leaving date must be after the start date' };
    const policy = body.policy ?? 'lebanese';
    if (typeof policy !== 'string' || !(timeOff.POLICIES as readonly string[]).includes(policy)) return { error: 'Policy must be "lebanese" or "custom"' };

    const trackingFromYear = body.trackingFromYear == null || body.trackingFromYear === '' ? null : Number(body.trackingFromYear);
    if (trackingFromYear !== null && !validYear(trackingFromYear)) return { error: 'Tracking start year is invalid' };
    if (trackingFromYear !== null && trackingFromYear < Number(startDate.slice(0, 4))) {
        return { error: 'Tracking cannot start before the year they joined' };
    }
    const openingDays = trackingFromYear === null ? 0 : Number(body.openingDays ?? 0);
    if (!Number.isFinite(openingDays) || Math.abs(openingDays) > 366 || !isHalfDayStep(openingDays)) {
        return { error: 'Opening balance must be a number in half-day steps (negative for a deficit)' };
    }
    return { value: { name, startDate, endDate, policy: policy as Policy, trackingFromYear, openingDays } };
};

const parseCarryover = (raw: unknown): Parsed<CarryoverInput> => {
    const body = asBody(raw);
    const member = parseMemberName(body.member);
    if (!member) return { error: 'Member is required' };
    const year = Number(body.year);
    if (!validYear(year)) return { error: 'Year is required' };
    const days = Number(body.days);
    if (!Number.isFinite(days) || Math.abs(days) > 366 || !isHalfDayStep(days)) {
        return { error: 'Days must be a number in half-day steps (negative carries a deficit)' };
    }
    const note = str(body.note);
    if (!note) return { error: 'A reason is required for a carry-over exception' };
    if (note.length > 1000) return { error: 'Reason must be at most 1000 characters' };
    return { value: { member, year, days, note } };
};

const parseRules = (input: unknown): Parsed<LeaveRules> => {
    const raw = asBody(input);
    if (!Array.isArray(raw.annualTiers) || !Array.isArray(raw.sickTiers)) {
        return { error: 'Rules must include annualTiers and sickTiers' };
    }
    const annualTiers = [];
    for (const item of raw.annualTiers as unknown[]) {
        const t = asBody(item);
        const minYears = nonNegNumber(t.minYears, 60);
        const days = nonNegNumber(t.days, 366);
        if (minYears === null || days === null || !Number.isInteger(minYears)) {
            return { error: 'Each annual tier needs whole "from years" and days in half-day steps' };
        }
        annualTiers.push({ minYears, days });
    }
    const sickTiers = [];
    for (const item of raw.sickTiers as unknown[]) {
        const t = asBody(item);
        const minMonths = nonNegNumber(t.minMonths, 720);
        const fullPayDays = nonNegNumber(t.fullPayDays, 366);
        const halfPayDays = nonNegNumber(t.halfPayDays, 366);
        if (minMonths === null || fullPayDays === null || halfPayDays === null || !Number.isInteger(minMonths)) {
            return { error: 'Each sick tier needs whole "from months" and day counts in half-day steps' };
        }
        sickTiers.push({ minMonths, fullPayDays, halfPayDays });
    }
    annualTiers.sort((a, b) => a.minYears - b.minYears);
    sickTiers.sort((a, b) => a.minMonths - b.minMonths);
    if (annualTiers[0]?.minYears !== 0) return { error: 'The first annual tier must start at 0 years' };
    if (sickTiers[0]?.minMonths !== 0) return { error: 'The first sick tier must start at 0 months' };
    if (new Set(annualTiers.map(t => t.minYears)).size !== annualTiers.length) return { error: 'Annual tiers must start at different years' };
    if (new Set(sickTiers.map(t => t.minMonths)).size !== sickTiers.length) return { error: 'Sick tiers must start at different months' };
    return { value: { annualTiers, sickTiers } };
};

const parseHolidays = (raw: unknown): Parsed<PublicHoliday[]> => {
    if (!Array.isArray(raw) || raw.length > 1000) return { error: 'Public holidays must be a list' };
    const out: PublicHoliday[] = [];
    for (const h of raw) {
        const name = str(h?.name);
        if (!isValidIsoDate(h?.date) || !name || name.length > 100) return { error: 'Each holiday needs a valid date and a name' };
        if (h.recurring !== undefined && typeof h.recurring !== 'boolean') return { error: 'A holiday is either recurring or not' };
        const first = Number(h.date.slice(0, 4));
        if (h.untilYear !== undefined && h.untilYear !== null) {
            if (!h.recurring || !Number.isInteger(h.untilYear) || h.untilYear < first || h.untilYear > 2100) {
                return { error: 'A recurring holiday can only stop in or after its first year' };
            }
            out.push({ date: h.date, name, recurring: true, untilYear: h.untilYear });
        } else {
            out.push(h.recurring ? { date: h.date, name, recurring: true } : { date: h.date, name });
        }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    // One-time holidays: one per date. Recurring ones: one per day of the year while they overlap.
    // A one-time holiday on a recurring one's date replaces it for that year.
    const oneTime = out.filter(h => !h.recurring);
    if (new Set(oneTime.map(h => h.date)).size !== oneTime.length) return { error: 'Only one holiday per date' };
    const recurring = out.filter(h => h.recurring);
    for (const [i, a] of recurring.entries()) {
        for (const b of recurring.slice(i + 1)) {
            const overlap = a.date.slice(5) === b.date.slice(5)
                && Number(a.date.slice(0, 4)) <= (b.untilYear ?? Infinity) && Number(b.date.slice(0, 4)) <= (a.untilYear ?? Infinity);
            if (overlap) return { error: `Two recurring holidays fall on the same day (${a.name}, ${b.name})` };
        }
    }
    return { value: out };
};

const parseClosureRows = (raw: unknown): Parsed<ClosureRow[]> => {
    if (!Array.isArray(raw)) return { error: 'Closing snapshot is required' };
    const rows: ClosureRow[] = [];
    for (const r of raw) {
        const member = parseMemberName(r?.member);
        const nums = ['entitlement', 'carriedIn', 'taken', 'booked', 'remaining', 'carryOut'].map(k => Number(r?.[k]));
        if (!member || nums.some(n => !Number.isFinite(n) || Math.abs(n) > 10_000)) return { error: 'Invalid closing snapshot' };
        const [entitlement, carriedIn, taken, booked, remaining, carryOut] = nums;
        rows.push({ member, entitlement, carriedIn, taken, booked, remaining, carryOut });
    }
    return { value: rows };
};

/** Sends 400 on a validation error; otherwise returns the value. */
const validated = <T>(res: Response, parsed: Parsed<T>): T | null => {
    if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return null;
    }
    return parsed.value;
};

/** Runs a model call, turning its TimeOffError into the right HTTP status. */
const handle = (res: Response, fn: () => void) => {
    try {
        fn();
    } catch (e) {
        if (e instanceof timeOff.TimeOffError) res.status(e.status).json({ error: e.message });
        else throw e;
    }
};

// ---------- handlers ----------

/**
 * Everything the Time Off view needs in one call. Admin and HR see everyone; a member
 * sees only their own record (or nothing until an admin links their account to one).
 */
export const getTimeOffData = (req: Request, res: Response) => {
    const user = req.user!;
    const common = {
        settings: timeOff.getSettings(),
        lebaneseRules: timeOff.LEBANESE_RULES,
        types: timeOff.TIME_OFF_TYPES,
    };
    if (user.role === 'admin' || user.role === 'hr') {
        return void res.json({
            ...common,
            entries: timeOff.listEntries(),
            members: timeOff.listMembers(),
            carryovers: timeOff.listCarryovers(),
            closures: timeOff.listClosures(),
            jiraPeople: jiraPeople(),
        });
    }
    const own = user.memberName;
    res.json({
        ...common,
        entries: own ? timeOff.listEntries(own) : [],
        members: own ? timeOff.listMembers().filter(m => m.name === own) : [],
        carryovers: own ? timeOff.listCarryovers(own) : [],
        closures: timeOff.listClosures().map(c => ({ ...c, rows: c.rows.filter(r => r.member === own) })),
    });
};

export const createTimeOff = (req: Request, res: Response) => {
    const input = validated(res, parseEntry(req.body));
    if (input) handle(res, () => res.status(201).json({ entry: timeOff.createEntry(input, actor(req)) }));
};

/** Time off running into the next year: the parts, one per year, saved together. */
export const saveSplitTimeOff = (req: Request, res: Response) => {
    const body = asBody(req.body);
    const id = body.id === null || body.id === undefined ? null : parseIntParam(String(body.id));
    if (body.id != null && id === null) return void res.status(400).json({ error: 'Invalid id' });
    if (!Array.isArray(body.parts) || body.parts.length < 2 || body.parts.length > 3) {
        return void res.status(400).json({ error: 'Send two or three parts, one per year' });
    }
    const parts: TimeOffInput[] = [];
    for (const raw of body.parts) {
        const part = validated(res, parseEntry(raw));
        if (!part) return;
        if (!part.startDate || !part.endDate) return void res.status(400).json({ error: 'Each part needs dates' });
        parts.push(part);
    }
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.member !== parts[0].member || p.type !== parts[0].type) {
            return void res.status(400).json({ error: 'All parts must be for the same member and type' });
        }
        const next = parts[i + 1];
        if (next && (p.endDate !== `${p.year}-12-31` || next.startDate !== `${p.year + 1}-01-01`)) {
            return void res.status(400).json({ error: 'Parts must follow on from each other at the turn of the year' });
        }
    }
    handle(res, () => res.status(id === null ? 201 : 200).json({ entries: timeOff.saveSplitEntries(id, parts, actor(req)) }));
};

export const updateTimeOff = (req: Request, res: Response) => {
    const id = parseIntParam(req.params.id);
    if (id === null) return void res.status(400).json({ error: 'Invalid id' });
    const input = validated(res, parseEntry(req.body));
    if (input) handle(res, () => res.json({ entry: timeOff.updateEntry(id, input, actor(req)) }));
};

export const deleteTimeOff = (req: Request, res: Response) => {
    const id = parseIntParam(req.params.id);
    if (id === null) return void res.status(400).json({ error: 'Invalid id' });
    handle(res, () => { timeOff.deleteEntry(id, actor(req)); res.json({ success: true }); });
};

export const createMember = (req: Request, res: Response) => {
    const input = validated(res, parseMember(req.body));
    if (input) handle(res, () => res.status(201).json({ member: timeOff.createMember(input, actor(req)) }));
};

export const updateMember = (req: Request, res: Response) => {
    const id = parseIntParam(req.params.id);
    if (id === null) return void res.status(400).json({ error: 'Invalid id' });
    const input = validated(res, parseMember(req.body));
    if (input) handle(res, () => res.json({ member: timeOff.updateMember(id, input, actor(req)) }));
};

export const deleteMember = (req: Request, res: Response) => {
    const id = parseIntParam(req.params.id);
    if (id === null) return void res.status(400).json({ error: 'Invalid id' });
    handle(res, () => { timeOff.deleteMember(id, actor(req)); res.json({ success: true }); });
};

export const upsertCarryover = (req: Request, res: Response) => {
    const input = validated(res, parseCarryover(req.body));
    if (input) handle(res, () => res.json({ carryover: timeOff.upsertCarryover(input, actor(req)) }));
};

export const deleteCarryover = (req: Request, res: Response) => {
    const id = parseIntParam(req.params.id);
    if (id === null) return void res.status(400).json({ error: 'Invalid id' });
    handle(res, () => { timeOff.deleteCarryover(id, actor(req)); res.json({ success: true }); });
};

export const closeYear = (req: Request, res: Response) => {
    const year = Number(req.body?.year);
    if (!validYear(year)) return void res.status(400).json({ error: 'Year is required' });
    const rows = validated(res, parseClosureRows(req.body?.rows));
    if (rows) handle(res, () => res.json({ closure: timeOff.closeYear(year, rows, actor(req)) }));
};

export const reopenYear = (req: Request, res: Response) => {
    const year = parseIntParam(req.params.year);
    if (year === null) return void res.status(400).json({ error: 'Invalid year' });
    handle(res, () => { timeOff.reopenYear(year, actor(req)); res.json({ success: true }); });
};

export const updateSettings = (req: Request, res: Response) => {
    const body = req.body ?? {};
    const patch: Partial<LeaveSettings> = {};
    if (body.carryoverCap !== undefined) {
        const cap = nonNegNumber(body.carryoverCap, 366);
        if (cap === null) return void res.status(400).json({ error: 'Carry-over cap must be 0 or more, in half-day steps' });
        patch.carryoverCap = cap;
    }
    if (body.customRules !== undefined) {
        const rules = validated(res, parseRules(body.customRules));
        if (!rules) return;
        patch.customRules = rules;
    }
    if (body.publicHolidays !== undefined) {
        const holidays = validated(res, parseHolidays(body.publicHolidays));
        if (!holidays) return;
        patch.publicHolidays = holidays;
    }
    res.json({ settings: timeOff.updateSettings(patch, actor(req)) });
};

export const listLog = (req: Request, res: Response) => {
    res.json({ log: timeOff.listLog(parseYearQuery(req), req.user!.role === 'admin') });
};
