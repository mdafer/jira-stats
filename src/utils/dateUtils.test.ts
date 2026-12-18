import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWorkingDay, workDayDurationFromIntervals, workDaysInRange } from './dateUtils.ts';

const MON_FRI = [1, 2, 3, 4, 5];
const at = (iso: string, h = 12) => new Date(`${iso}T${String(h).padStart(2, '0')}:00:00`).getTime();

test('a public holiday on a weekday is not a working day', () => {
    const holidays = new Set(['2026-12-25']);
    assert.equal(isWorkingDay(new Date(at('2026-12-25')), MON_FRI, holidays), false);
    assert.equal(isWorkingDay(new Date(at('2026-12-24')), MON_FRI, holidays), true);
    assert.equal(isWorkingDay(new Date(at('2026-12-26')), MON_FRI, holidays), false); // Saturday
});

test('working days in a range leave out holidays and weekends', () => {
    // Mon 21 – Sun 27 Dec 2026: 5 weekdays, 24 and 25 are holidays.
    assert.equal(workDaysInRange(at('2026-12-21'), at('2026-12-27'), MON_FRI), 5);
    assert.equal(workDaysInRange(at('2026-12-21'), at('2026-12-27'), MON_FRI, new Set(['2026-12-24', '2026-12-25'])), 3);
});

test('time in progress does not count holidays', () => {
    const intervals = [{ start: at('2026-12-23', 9), end: at('2026-12-28', 17) }];
    assert.equal(workDayDurationFromIntervals(intervals, MON_FRI), 4); // Wed, Thu, Fri, Mon
    assert.equal(workDayDurationFromIntervals(intervals, MON_FRI, new Set(['2026-12-25'])), 3);
});
