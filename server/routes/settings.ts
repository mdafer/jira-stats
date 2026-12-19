import { Router, type Request, type Response } from 'express';
import { actor, requireAuth, requireRole } from '../middleware/auth.js';
import * as settings from '../models/settings.js';
import { getSettings as getLeaveSettings } from '../models/timeOff.js';
import { expandHolidayDates } from '../utils/holidays.js';

const router = Router();

// ---------- app-wide settings ----------

const parseWorkDays = (v: unknown): number[] | null => {
    if (!Array.isArray(v) || v.length > 7) return null;
    if (!v.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
    const days = Array.from(new Set(v as number[])).sort((a, b) => a - b);
    return days.length ? days : null;
};

// Everyone signed in needs the work week and the public holiday dates (Jira metrics, time-off day counts).
// Recurring holidays are sent as dates up to five years ahead, which covers the Jira data.
router.get('/settings', requireAuth, (_req: Request, res: Response) => {
    const holidays = getLeaveSettings().publicHolidays;
    const first = holidays.reduce((y, h) => Math.min(y, Number(h.date.slice(0, 4))), new Date().getFullYear());
    res.json({ ...settings.getAppSettings(), holidays: expandHolidayDates(holidays, first, new Date().getFullYear() + 5) });
});

router.put('/settings', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
    const patch: Partial<settings.AppSettings> = {};
    if (req.body?.workDays !== undefined) {
        const workDays = parseWorkDays(req.body.workDays);
        if (!workDays) return void res.status(400).json({ error: 'Choose at least one working day' });
        patch.workDays = workDays;
    }
    const updated = settings.updateAppSettings(patch, actor(req));
    res.json({ settings: updated });
});

// ---------- per-user preferences ----------

/** Allowed preference keys and the shape each must have. */
const PREFERENCES: Record<string, (v: unknown) => boolean> = {
    epicTimelineHiddenEpics: v => Array.isArray(v) && v.length <= 1000 && v.every(x => typeof x === 'string' && x.length <= 200),
};

router.get('/preferences/:key', requireAuth, (req: Request, res: Response) => {
    const key = String(req.params.key);
    if (!PREFERENCES[key]) return void res.status(404).json({ error: 'Unknown preference' });
    res.json({ value: settings.getPreference(req.user!.id, key) });
});

router.put('/preferences/:key', requireAuth, (req: Request, res: Response) => {
    const key = String(req.params.key);
    const valid = PREFERENCES[key];
    if (!valid) return void res.status(404).json({ error: 'Unknown preference' });
    if (!valid(req.body?.value)) return void res.status(400).json({ error: 'Invalid value' });
    settings.setPreference(req.user!.id, key, req.body.value);
    res.json({ value: req.body.value });
});

export default router;
