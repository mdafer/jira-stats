// Run with `yarn test` (node --test). Node runs TypeScript directly, so keep imports
// to files with explicit .ts extensions and type-only imports elsewhere.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CarryoverOverride, LeaveRules, TeamMember, TimeOffEntry, YearClosure } from '../services/timeOffService';
import {
    annualBalances,
    annualEntitlement,
    completedMonths,
    daysAsMonths,
    firstTrackedYear,
    noBalanceReason,
    sickLeaveSummary,
} from './leavePolicy.ts';
import { workDaysBetween } from './timeOffUtils.ts';

/** Lebanese Labour Law values, as served by the backend. */
const LEB: LeaveRules = {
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

const member = (over: Partial<TeamMember> = {}): TeamMember => ({
    id: 1,
    name: 'A',
    startDate: '2024-01-01',
    endDate: null,
    policy: 'lebanese',
    trackingFromYear: null,
    openingDays: 0,
    createdAt: 0,
    updatedAt: 0,
    ...over,
});

let nextId = 1;
const entry = (year: number, days: number, opts: { dated?: boolean; type?: string; member?: string; start?: string; report?: boolean } = {}): TimeOffEntry => {
    const dated = opts.dated ?? true;
    const start = opts.start ?? `${year}-03-02`;
    return {
        id: nextId++,
        member: opts.member ?? 'A',
        year,
        type: opts.type ?? 'Annual Leave',
        startDate: dated ? start : null,
        endDate: dated ? start : null,
        days,
        note: '',
        medicalReport: opts.report ?? true,
        medicalReportRef: '',
        createdAt: 0,
        updatedAt: 0,
    };
};

const override = (year: number, days: number): CarryoverOverride => ({ id: nextId++, member: 'A', year, days, note: 'approved', createdAt: 0, updatedAt: 0 });

/** [year, entitlement, carriedIn, taken, booked, remaining, carryOut] per year. */
const summary = (rows: ReturnType<typeof annualBalances>) =>
    rows.map(b => [b.year, b.entitlement.days, b.carriedIn, b.taken, b.booked, b.remaining, b.carryOut]);

describe('annual entitlement', () => {
    it('prorates a mid-year joiner by days employed', () => {
        // 184 of 365 days × 15 = 7.56 → 7.5
        assert.equal(annualEntitlement('2026-07-01', 2026, LEB).days, 7.5);
    });

    it('gives the full amount from the year after joining', () => {
        assert.equal(annualEntitlement('2025-07-01', 2026, LEB).days, 15);
    });

    it('gives nothing before the start year', () => {
        assert.equal(annualEntitlement('2027-03-01', 2026, LEB).notStarted, true);
    });

    it('switches tier on the work anniversary', () => {
        // 5 years on 1 Jul 2026: 181 days @15 + 184 days @17 = 16.008 → 16
        const e = annualEntitlement('2021-07-01', 2026, LEB);
        assert.equal(e.days, 16);
        assert.deepEqual(e.segments.map(s => [s.from, s.rate]), [['2026-01-01', 15], ['2026-07-01', 17]]);
    });

    it('uses the higher tiers for long service', () => {
        assert.equal(annualEntitlement('2015-01-01', 2026, LEB).days, 19);
        assert.equal(annualEntitlement('2000-01-01', 2026, LEB).days, 21);
    });

    it('stops accruing on the leaving date', () => {
        // 6 years' service (17-day tier), employed 1 Jan – 30 Jun 2026: 181/365 × 17 = 8.43 → 8.5
        const e = annualEntitlement('2020-01-01', 2026, LEB, '2026-06-30');
        assert.equal(e.days, 8.5);
        assert.equal(e.prorated, true);
    });
});

describe('annual balances and carry-over', () => {
    const entries = [
        entry(2024, 5),
        entry(2025, 20),
        entry(2025, 2, { dated: false }),
        entry(2026, 3, { type: 'Sick' }), // not deducted from annual leave
    ];

    it('carries unused days up to the cap and a deficit in full', () => {
        assert.deepEqual(summary(annualBalances(member(), entries, [], 5, LEB, 2026)), [
            [2024, 15, 0, 5, 0, 10, 5],
            [2025, 15, 5, 20, 2, -2, -2],
            [2026, 15, -2, 0, 0, 13, 5],
        ]);
    });

    it('lets an exception replace the default carry-over', () => {
        const rows = annualBalances(member(), entries, [override(2024, 10)], 5, LEB, 2026);
        assert.deepEqual(rows.map(b => [b.year, b.carriedIn, b.remaining, b.carryOut]), [
            [2024, 0, 10, 10],
            [2025, 10, 3, 3],
            [2026, 3, 18, 5],
        ]);
        assert.equal(rows[1].carriedInOverride?.days, 10);
    });

    it('starts from the opening balance when tracking starts later', () => {
        const m = member({ startDate: '2014-04-01', trackingFromYear: 2025, openingDays: 4 });
        const rows = annualBalances(m, [entry(2025, 10)], [], 5, LEB, 2026);
        assert.deepEqual(summary(rows), [
            [2025, 19, 4, 10, 0, 13, 5],
            [2026, 19, 5, 0, 0, 24, 5],
        ]);
        assert.equal(rows[0].openingBalance, true);
        assert.equal(rows[1].openingBalance, false);
        assert.equal(firstTrackedYear(m), 2025);
        assert.equal(noBalanceReason(m, 2024), 'Tracked from 2025');
    });

    it('accepts a negative opening balance', () => {
        const m = member({ startDate: '2015-04-01', trackingFromYear: 2026, openingDays: -3 });
        assert.equal(annualBalances(m, [], [], 5, LEB, 2026)[0].remaining, 16);
    });

    it('stops at the leaving year', () => {
        const m = member({ startDate: '2024-01-01', endDate: '2025-06-30' });
        const rows = annualBalances(m, [entry(2024, 15)], [], 5, LEB, 2026);
        assert.deepEqual(rows.map(b => b.year), [2024, 2025]);
        assert.equal(rows[1].leftThisYear, true);
        assert.equal(rows[1].entitlement.days, 7.5);
        assert.equal(noBalanceReason(m, 2026), 'Left on 2025-06-30');
    });

    it('uses frozen figures for a closed year, whatever the rules say now', () => {
        const closures: YearClosure[] = [{
            year: 2024,
            closedBy: 'HR',
            closedAt: 0,
            rows: [{ member: 'A', entitlement: 14, carriedIn: 0, taken: 5, booked: 0, remaining: 9, carryOut: 4 }],
        }];
        const rows = annualBalances(member(), entries, [], 5, LEB, 2025, closures);
        assert.equal(rows[0].closed, true);
        assert.deepEqual(summary(rows)[0], [2024, 14, 0, 5, 0, 9, 4]);
        // The next open year carries in the frozen value.
        assert.equal(rows[1].closed, false);
        assert.equal(rows[1].carriedIn, 4);
    });
});

describe('sick leave pay coverage', () => {
    const sick = (start: string, days: number, report = true) => entry(2026, days, { type: 'Sick', member: 'S', start, report });

    it('uses the tier at each leave start, full pay first, then half, then unpaid', () => {
        // Started 15 Nov 2025: in January not yet eligible; from 15 Feb tier 1 (15 full / 15 half).
        const s = sickLeaveSummary('2025-11-15', [sick('2026-01-10', 2), sick('2026-03-01', 10, false), sick('2026-05-01', 25)], 2026, LEB);
        assert.deepEqual(s.allocations.map(a => [a.tierIndex, a.fullPay, a.halfPay, a.unpaid]), [
            [0, 0, 0, 2],
            [1, 10, 0, 0],
            [1, 5, 15, 5],
        ]);
        assert.deepEqual([s.total, s.fullPay, s.halfPay, s.unpaid, s.missingReports], [37, 15, 15, 7, 1]);
    });

    it('moves to the next tier once the service threshold is passed', () => {
        // Started 1 Jun 2024: tier 1 in January 2026, tier 2 (30/30) from 1 Jun 2026.
        const s = sickLeaveSummary('2024-06-01', [sick('2026-01-05', 20), sick('2026-07-01', 20)], 2026, LEB);
        assert.deepEqual(s.allocations.map(a => [a.tierIndex, a.fullPay, a.halfPay, a.unpaid]), [
            [1, 15, 5, 0],
            [2, 15, 5, 0],
        ]);
    });

    it('counts completed months on the day of the month', () => {
        assert.equal(completedMonths(new Date(2025, 10, 15), new Date(2026, 1, 14)), 2);
        assert.equal(completedMonths(new Date(2025, 10, 15), new Date(2026, 1, 15)), 3);
    });

    it('describes day counts as months', () => {
        assert.equal(daysAsMonths(15), '0.5 month (15 days)');
        assert.equal(daysAsMonths(45), '1.5 months (45 days)');
        assert.equal(daysAsMonths(0), '0 days');
    });
});

describe('working days', () => {
    const MON_FRI = [1, 2, 3, 4, 5];

    it('counts working days in a range', () => {
        // Mon 2 Mar – Sun 8 Mar 2026
        assert.equal(workDaysBetween('2026-03-02', '2026-03-08', MON_FRI), 5);
    });

    it('leaves out public holidays on working days only', () => {
        const holidays = new Set(['2026-03-04', '2026-03-07']); // a Wednesday and a Saturday
        assert.equal(workDaysBetween('2026-03-02', '2026-03-08', MON_FRI, holidays), 4);
    });

    it('returns 0 for an inverted range', () => {
        assert.equal(workDaysBetween('2026-03-08', '2026-03-02', MON_FRI), 0);
    });
});

it('splitByYear cuts a range at the new year', async () => {
    const { splitByYear } = await import('./timeOffUtils.ts');
    assert.deepEqual(splitByYear('2026-12-28', '2027-01-05'), [
        { year: 2026, startDate: '2026-12-28', endDate: '2026-12-31' },
        { year: 2027, startDate: '2027-01-01', endDate: '2027-01-05' },
    ]);
    assert.deepEqual(splitByYear('2026-03-02', '2026-03-06'), [{ year: 2026, startDate: '2026-03-02', endDate: '2026-03-06' }]);
});

it('uncountedDays lists holidays and days off with their reasons', async () => {
    const { uncountedDays } = await import('./timeOffUtils.ts');
    const holidays = [
        { date: '2026-12-24', name: 'Christmas Eve' },
        { date: '2026-12-25', name: 'Christmas' },
        { date: '2026-12-26', name: 'Boxing Day' },
        { date: '2027-01-01', name: 'New Year' },
    ];
    // Mon-Fri; Thu 24 Dec 2026 to Sun 3 Jan 2027.
    const runs = uncountedDays('2026-12-24', '2027-01-03', [1, 2, 3, 4, 5], holidays);
    assert.deepEqual(runs.map(r => [r.startDate, r.endDate, r.days, r.reason, r.names]), [
        ['2026-12-24', '2026-12-24', 1, 'holiday', ['Christmas Eve']],
        ['2026-12-25', '2026-12-25', 1, 'holiday', ['Christmas']],
        ['2026-12-26', '2026-12-27', 2, 'weekend', ['Boxing Day']],
        ['2027-01-01', '2027-01-01', 1, 'holiday', ['New Year']],
        ['2027-01-02', '2027-01-03', 2, 'weekend', []],
    ]);
    // The weekend follows the work week: with a Friday-Saturday weekend, Sunday 3 Jan is counted.
    const friSat = uncountedDays('2027-01-01', '2027-01-03', [0, 1, 2, 3, 4], holidays);
    assert.deepEqual(friSat.map(r => [r.startDate, r.endDate, r.reason, r.names]), [['2027-01-01', '2027-01-02', 'weekend', ['New Year']]]);
    assert.deepEqual(uncountedDays('2026-12-21', '2026-12-23', [1, 2, 3, 4, 5], holidays), []);
});

it('holidayImportCandidates merges holidays across years and maps them onto the target year', async () => {
    const { holidayImportCandidates } = await import('./timeOffUtils.ts');
    const all = [
        { date: '2024-01-01', name: 'New Year' },
        { date: '2024-02-29', name: 'Leap Day' },
        { date: '2024-04-10', name: 'Eid al-Fitr' },
        { date: '2024-04-11', name: 'Eid al-Fitr' },
        { date: '2025-01-01', name: 'New Year' },
        { date: '2025-03-30', name: 'Eid al-Fitr' },
        { date: '2025-12-25', name: 'Christmas' },
        { date: '2026-12-25', name: 'Christmas' },
        { date: '2026-05-01', name: 'Labour Day' },
        { date: '2027-05-01', name: 'Workers Day' },
        { date: '2027-03-20', name: 'Eid al-Fitr' },
    ];
    const c = holidayImportCandidates(all, 2027);
    assert.deepEqual(c.map(x => [x.name, x.dates, x.sourceYears, x.present, x.replaces.length, x.moves]), [
        ['New Year', ['2027-01-01'], [2025, 2024], false, 0, false],
        ['Eid al-Fitr', ['2027-03-30'], [2025], false, 0, true],
        ['Eid al-Fitr', ['2027-04-10', '2027-04-11'], [2024], false, 0, true],
        ['Labour Day', ['2027-05-01'], [2026], false, 1, false],
        ['Christmas', ['2027-12-25'], [2026, 2025], false, 0, false],
    ]);
    // 29 Feb has no date in 2027, so Leap Day isn't offered; Christmas is already in 2026.
    assert.equal(holidayImportCandidates(all, 2026).find(x => x.name === 'Christmas')?.present, true);
});

it('expandHolidays repeats recurring holidays each year, and a one-time holiday replaces one', async () => {
    const { expandHolidays, holidayImportCandidates } = await import('./timeOffUtils.ts');
    const stored = [
        { date: '2025-01-01', name: 'New Year', recurring: true },
        { date: '2024-02-29', name: 'Leap Day', recurring: true },
        { date: '2025-12-25', name: 'Christmas', recurring: true, untilYear: 2026 },
        { date: '2026-01-01', name: 'New Year (moved)' },
        { date: '2026-04-10', name: 'Eid al-Fitr' },
    ];
    assert.deepEqual(expandHolidays(stored, 2024, 2028).map(h => [h.date, h.name, h.recurring]), [
        ['2024-02-29', 'Leap Day', true],
        ['2025-01-01', 'New Year', true],
        ['2025-12-25', 'Christmas', true],
        ['2026-01-01', 'New Year (moved)', false],
        ['2026-04-10', 'Eid al-Fitr', false],
        ['2026-12-25', 'Christmas', true],
        ['2027-01-01', 'New Year', true],
        ['2028-01-01', 'New Year', true],
        ['2028-02-29', 'Leap Day', true],
    ]);
    // Only one-time holidays are offered for import; a recurring one already covers the date.
    assert.deepEqual(holidayImportCandidates(stored, 2027).map(c => [c.name, c.dates]), [
        ['New Year (moved)', ['2027-01-01']],
        ['Eid al-Fitr', ['2027-04-10']],
    ]);
    assert.equal(holidayImportCandidates(stored, 2027)[0].replaces[0].name, 'New Year');
});
