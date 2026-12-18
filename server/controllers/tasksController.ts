import type { Request, Response } from 'express';
import { fetchJiraIssues } from '../services/jiraService.js';
import * as database from '../models/database.js';

export const getTasks = async (_req: Request, res: Response) => {
    try {
        const tasks = database.getTasks();
        const metadata = database.getMetadata();

        // Serve from cache if populated
        if (tasks.length > 0) {
            res.json({ tasks, metadata, fromCache: true });
            return;
        }

        // Empty cache — do initial fetch from Jira
        const fetchedTasks = await fetchJiraIssues();
        const jql = process.env.JIRA_JQL || 'project = "AM" order by created DESC';
        database.saveTasks(fetchedTasks, jql);
        const newMetadata = database.getMetadata();

        res.json({ tasks: fetchedTasks, metadata: newMetadata, fromCache: false });
    } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        console.error('[getTasks] Jira fetch failed:', err.message);
        res.status(502).json({ error: err.message, tasks: [], metadata: null });
    }
};

export const refreshTasks = async (_req: Request, res: Response) => {
    try {
        const tasks = await fetchJiraIssues();
        const jql = process.env.JIRA_JQL || 'project = "AM" order by created DESC';
        database.saveTasks(tasks, jql);
        database.deleteRemovedTasks(tasks.map(t => t.ID));
        const metadata = database.getMetadata();

        res.json({ tasks: database.getTasks(), metadata, fromCache: false });
    } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        console.error('[refreshTasks] Jira fetch failed:', err.message);
        res.status(502).json({ error: err.message });
    }
};

export const refreshTasksByIds = async (req: Request, res: Response) => {
    try {
        const ids: unknown = req.body?.ids;
        if (!Array.isArray(ids) || ids.length === 0 || !ids.every(id => typeof id === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/i.test(id))) {
            res.status(400).json({ error: 'Body must include { ids: string[] } with valid Jira issue keys' });
            return;
        }

        const baseJql = process.env.JIRA_JQL || 'project = "AM" order by created DESC';
        const keyList = ids.map(id => `"${id}"`).join(',');
        const scopedJql = `key in (${keyList})`;

        const tasks = await fetchJiraIssues(undefined, scopedJql);
        database.saveTasks(tasks, baseJql);
        const metadata = database.getMetadata();

        res.json({ tasks: database.getTasks(), metadata, fromCache: false });
    } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        console.error('[refreshTasksByIds] Jira fetch failed:', err.message);
        res.status(502).json({ error: err.message });
    }
};

export const clearCacheHandler = (_req: Request, res: Response) => {
    database.clearCache();
    res.json({ success: true });
};

export const getCacheStatus = (_req: Request, res: Response) => {
    const metadata = database.getMetadata();
    res.json({ metadata });
};
