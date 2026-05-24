import { Router } from 'express';
import { getTasks, refreshTasks, refreshTasksByIds, clearCacheHandler, getCacheStatus } from '../controllers/tasksController.js';

const router = Router();

router.get('/tasks', getTasks);
router.post('/tasks/refresh', refreshTasks);
router.post('/tasks/refresh-by-ids', refreshTasksByIds);
router.delete('/cache', clearCacheHandler);
router.get('/cache/status', getCacheStatus);

export default router;
