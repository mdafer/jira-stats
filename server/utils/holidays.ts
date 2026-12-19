import type { PublicHoliday } from '../models/timeOff.js';

/**
 * The holiday dates from `fromYear` to `toYear`. A one-time holiday is its date; a recurring one falls
 * on the same day every year from the year of its date (to `untilYear`, if it was stopped). A 29 Feb
 * holiday only falls in leap years. Mirrors expandHolidays in the frontend's timeOffUtils.
 */
export const expandHolidayDates = (stored: readonly PublicHoliday[], fromYear: number, toYear: number): string[] => {
    const dates = new Set<string>();
    for (const h of stored) {
        const first = Number(h.date.slice(0, 4));
        if (!h.recurring) {
            if (first >= fromYear && first <= toYear) dates.add(h.date);
            continue;
        }
        const last = Math.min(toYear, h.untilYear ?? toYear);
        for (let y = Math.max(first, fromYear); y <= last; y++) {
            const iso = `${y}${h.date.slice(4)}`;
            const d = new Date(Date.UTC(y, Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
            if (d.getUTCDate() === Number(iso.slice(8, 10))) dates.add(iso);
        }
    }
    return [...dates].sort();
};
