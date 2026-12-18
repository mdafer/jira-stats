import type { JiraTask, SprintInfo } from '../types/jira.js';
import type { JiraIssue, JiraSearchResponse, JiraSprintField } from '../types/jiraApi.js';
import { populateStages } from '../utils/jiraUtils.js';

// Read when used, not at import: index.ts loads .env after its imports have been evaluated.
const jiraDomain = () => (process.env.JIRA_DOMAIN || '').replace(/\/+$/, '');

export const fetchJiraIssues = async (
    onProgress?: (fetched: number, total: number) => void,
    jqlOverride?: string
): Promise<JiraTask[]> => {
    const email = process.env.JIRA_EMAIL || '';
    const token = process.env.JIRA_TOKEN || '';
    const jql = jqlOverride || process.env.JIRA_JQL || 'project = "AM" order by created DESC';
    const JIRA_DOMAIN = jiraDomain();
    if (!JIRA_DOMAIN) throw new Error('JIRA_DOMAIN is not set');

    const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');

    const getHeaders = (useBearer: boolean): Record<string, string> => {
        const h: Record<string, string> = {
            'Accept': 'application/json',
            'X-Atlassian-Token': 'no-check',
            'User-Agent': 'Jira-Data-Extractor'
        };
        if (useBearer) {
            h['Authorization'] = `Bearer ${token}`;
        } else {
            h['Authorization'] = `Basic ${basicAuth}`;
        }
        return h;
    };

    const batchSize = 100;
    let allIssues: JiraIssue[] = [];
    let useBearer = false;
    const maxIterations = 50;
    let iteration = 0;
    let nextPageToken: string | null = null;
    let isLast = false;

    while (!isLast && iteration < maxIterations) {
        let url = `${JIRA_DOMAIN}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=${batchSize}&expand=changelog&fields=*all`;

        if (nextPageToken) {
            url += `&nextPageToken=${encodeURIComponent(nextPageToken)}`;
        }

        let response = await fetch(url, {
            method: 'GET',
            headers: getHeaders(useBearer)
        });

        if ((response.status === 403 || response.status === 401) && !useBearer) {
            useBearer = true;
            response = await fetch(url, {
                method: 'GET',
                headers: getHeaders(true)
            });
        }

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`API ${response.status}: ${errorText.substring(0, 100)}`);
        }

        const result = (await response.json()) as JiraSearchResponse;
        const currentBatchSize = result.issues?.length || 0;

        if (currentBatchSize === 0) {
            break;
        }

        const newIssues = (result.issues || []).filter(issue => !allIssues.some(existing => existing.key === issue.key));

        if (newIssues.length === 0) {
            break;
        }

        allIssues = [...allIssues, ...newIssues];

        isLast = result.isLast === true;
        nextPageToken = result.nextPageToken || null;

        if (onProgress) {
            onProgress(allIssues.length, allIssues.length);
        }

        iteration++;
    }

    if (iteration >= maxIterations) {
        console.warn(`[Jira Fetch] Reached maximum iterations (${maxIterations}), stopping fetch`);
    }

    return allIssues.map(issue => transformIssue(issue));
};

const transformIssue = (issue: JiraIssue): JiraTask => {
    const intervals = populateStages(issue);
    const stageObj: Record<string, number> = {};

    intervals.forEach(interval => {
        stageObj[interval.status] = (stageObj[interval.status] || 0) + interval.duration;
    });

    let sprintName = 'Backlog';
    let sprintStart: string | undefined;
    let sprintEnd: string | undefined;
    let sprints: SprintInfo[] = [];
    let storyPoints = 0;

    const isSubtask = !!issue.fields.issuetype?.subtask;
    let parentID: string | undefined;
    let parentName: string | undefined;

    // Epic: only treat the parent as Epic when it is actually an Epic.
    // For sub-tasks the parent is a Story/Task — capture it as parent info, not as Epic.
    let epicName = '';
    if (issue.fields.parent) {
        parentID = issue.fields.parent.key;
        parentName = issue.fields.parent.fields?.summary;
        const parentType = issue.fields.parent.fields?.issuetype?.name;
        if (parentType === 'Epic' && parentName) {
            epicName = parentName;
        }
    }

    Object.keys(issue.fields).forEach(key => {
        // Detect Sprint
        if (key.includes('customfield_') && Array.isArray(issue.fields[key])) {
            const arr = issue.fields[key] as JiraSprintField[];
            const sprintData = arr[0];
            if (sprintData && sprintData.name) {
                sprintName = sprintData.name;
                sprintStart = sprintData.startDate;
                sprintEnd = sprintData.endDate || sprintData.completeDate;
                sprints = arr
                    .filter((s): s is JiraSprintField & { name: string } => !!s?.name)
                    .map(s => ({
                        name: s.name,
                        startDate: s.startDate,
                        endDate: s.endDate || s.completeDate,
                        state: s.state,
                    }));
            }
        }
        // Detect Story Points common custom field IDs
        if (key === 'customfield_10016' || key === 'customfield_10002') {
            storyPoints = Number(issue.fields[key]) || 0;
        }
        // Detect Epic Link (classic Jira projects) - common custom field IDs
        if (!epicName && (key === 'customfield_10014' || key === 'customfield_10008') && issue.fields[key]) {
            const epic = issue.fields[key];
            epicName = typeof epic === 'string' ? epic : (epic as { name?: string } | null)?.name || '';
        }
    });

    return {
        ID: issue.key,
        Link: `${jiraDomain()}/browse/${issue.key}`,
        Name: issue.fields.summary || '',
        Type: issue.fields.issuetype?.name || 'Task',
        Epic: epicName,
        AssigneeName: issue.fields.assignee?.displayName || 'Unassigned',
        Status: issue.fields.status?.name || 'Unknown',
        StatusCategory: issue.fields.status?.statusCategory?.name || 'To Do',
        Sprint: sprintName,
        SprintStart: sprintStart,
        SprintEnd: sprintEnd,
        Sprints: sprints,
        IsSubtask: isSubtask,
        ParentID: parentID,
        ParentName: parentName,
        TimeSpent: issue.fields.timespent ? issue.fields.timespent / 3600 / 8 : 0,
        StagesDurations: stageObj,
        Stages: intervals.map(i => ({
            status: i.status,
            start: i.start.toISOString(),
            end: i.end.toISOString(),
            duration: i.duration,
            assignee: i.assignee
        })),
        Created: issue.fields.created,
        StoryPoints: storyPoints
    };
};
