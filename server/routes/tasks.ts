import { Router } from 'express';
import { getTasks, refreshTasks, refreshTasksByIds, clearCacheHandler, getCacheStatus } from '../controllers/tasksController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// Jira dashboards: admins and team members (HR accounts don't see Jira data).
const viewJira = [requireAuth, requireRole('admin', 'member')];

router.get('/tasks', ...viewJira, getTasks);
router.post('/tasks/refresh', ...viewJira, refreshTasks);
router.post('/tasks/refresh-by-ids', ...viewJira, refreshTasksByIds);
router.get('/cache/status', ...viewJira, getCacheStatus);
router.delete('/cache', requireAuth, requireRole('admin'), clearCacheHandler);

export default router;
