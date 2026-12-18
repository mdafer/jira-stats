import { Router } from 'express';
import * as c from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// Session — reachable before sign-in / while a password change is pending.
router.post('/auth/login', c.login);
router.post('/auth/logout', c.logout);
router.get('/auth/me', c.me);
router.post('/auth/password', c.changePassword);

// Account management — admin only.
router.get('/users', requireAuth, requireRole('admin'), c.listUsers);
router.post('/users', requireAuth, requireRole('admin'), c.createUser);
router.put('/users/:id', requireAuth, requireRole('admin'), c.updateUser);
router.post('/users/:id/reset-password', requireAuth, requireRole('admin'), c.resetPassword);

export default router;
