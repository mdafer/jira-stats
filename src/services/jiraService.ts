import type { JiraTask } from '../types/jira';
import { api } from './http';

export interface CacheMetadata {
    lastFetch: number;
    totalTasks: number;
    jql: string;
}

export interface TasksResponse {
    tasks: JiraTask[];
    metadata: CacheMetadata | null;
    fromCache: boolean;
    error?: string;
}

export const apiClient = {
    getTasks: (): Promise<TasksResponse> => api('GET', '/tasks'),

    refreshTasks: (): Promise<TasksResponse> => api('POST', '/tasks/refresh'),

    refreshTasksByIds: (ids: string[]): Promise<TasksResponse> => api('POST', '/tasks/refresh-by-ids', { ids }),

    clearCache: (): Promise<{ success: boolean }> => api('DELETE', '/cache'),

    getCacheStatus: (): Promise<{ metadata: CacheMetadata | null }> => api('GET', '/cache/status'),
};
