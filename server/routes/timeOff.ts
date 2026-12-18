import { Router } from 'express';
import * as c from '../controllers/timeOffController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// Any signed-in user can read; the handler limits members to their own record.
router.get('/time-off', requireAuth, c.getTimeOffData);

// Everything else is for admin and HR.
const manage = [requireAuth, requireRole('admin', 'hr')];

router.get('/time-off/log', ...manage, c.listLog);

router.post('/time-off/entries', ...manage, c.createTimeOff);
router.post('/time-off/entries/split', ...manage, c.saveSplitTimeOff);
router.put('/time-off/entries/:id', ...manage, c.updateTimeOff);
router.delete('/time-off/entries/:id', ...manage, c.deleteTimeOff);

router.post('/time-off/members', ...manage, c.createMember);
router.put('/time-off/members/:id', ...manage, c.updateMember);
router.delete('/time-off/members/:id', ...manage, c.deleteMember);

router.put('/time-off/carryovers', ...manage, c.upsertCarryover);
router.delete('/time-off/carryovers/:id', ...manage, c.deleteCarryover);

router.post('/time-off/closures', ...manage, c.closeYear);
router.delete('/time-off/closures/:year', ...manage, c.reopenYear);

router.put('/time-off/settings', ...manage, c.updateSettings);

export default router;
