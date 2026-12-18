import dotenv from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '..', '.env'), quiet: true });

import express from 'express';
import { initDatabase, saveTasks, getTasks, deleteRemovedTasks } from './models/database.js';
import { fetchJiraIssues } from './services/jiraService.js';
import tasksRouter from './routes/tasks.js';
import timeOffRouter from './routes/timeOff.js';
import authRouter from './routes/auth.js';
import settingsRouter from './routes/settings.js';
import { initAppDatabase, scheduleBackups } from './models/appDb.js';
import { ensureAdminAccount } from './models/users.js';
import { loadSession } from './middleware/auth.js';
import { crossOrigin, requireAppHeader } from './middleware/cors.js';

const app = express();
const PORT = Number(process.env.SERVER_PORT) || 3001;

// Behind nginx: trust X-Forwarded-* from private networks so req.ip / req.secure are the client's.
app.set('trust proxy', 'loopback, linklocal, uniquelocal');
// Same server only unless CORS_ORIGINS lists other origins (see middleware/cors.ts).
app.use(crossOrigin());
app.use(express.json());

// Jira cache (disposable) and the app database (accounts + time off; backed up daily)
initDatabase();
initAppDatabase();
await ensureAdminAccount();
scheduleBackups();

// Routes — every /api route except sign-in requires a session (see middleware/auth.ts)
app.use('/api', requireAppHeader);
app.use('/api', loadSession);
app.use('/api', authRouter);
app.use('/api', tasksRouter);
app.use('/api', timeOffRouter);
app.use('/api', settingsRouter);

// Health check
app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
});

const SYNC_INTERVAL_MINUTES = Number(process.env.SYNC_INTERVAL_MINUTES) || 30;

const runIncrementalSync = async () => {
    try {
        const jql = process.env.JIRA_JQL || 'project = "AM" order by created DESC';
        const tasks = await fetchJiraIssues();
        saveTasks(tasks, jql);
        deleteRemovedTasks(tasks.map(t => t.ID));
        console.log(`[sync] Incremental update complete — ${getTasks().length} tasks cached`);
    } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        console.error('[sync] Incremental update failed:', err.message);
    }
};

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`[sync] Incremental sync every ${SYNC_INTERVAL_MINUTES} minute(s)`);
    setInterval(runIncrementalSync, SYNC_INTERVAL_MINUTES * 60 * 1000);
});
