/** The parts of Jira's REST API responses (search/jql with expand=changelog) that the sync reads. */

export interface JiraChangeItem {
    field: string;
    /** New value's display text (Jira's field name, not Object#toString). */
    toString?: string | null;
}

export interface JiraHistory {
    created: string;
    items: JiraChangeItem[];
}

export interface JiraSprintField {
    name?: string;
    startDate?: string;
    endDate?: string;
    completeDate?: string;
    state?: string;
}

export interface JiraIssueFields {
    created: string;
    summary?: string;
    timespent?: number | null;
    issuetype?: { name?: string; subtask?: boolean } | null;
    assignee?: { displayName?: string } | null;
    status?: { name?: string; statusCategory?: { name?: string } } | null;
    parent?: { key: string; fields?: { summary?: string; issuetype?: { name?: string } } } | null;
    /** Custom fields (sprints, story points, epic link) differ per Jira site. */
    [customField: string]: unknown;
}

export interface JiraIssue {
    key: string;
    fields: JiraIssueFields;
    changelog?: { histories?: JiraHistory[] };
}

export interface JiraSearchResponse {
    issues?: JiraIssue[];
    isLast?: boolean;
    nextPageToken?: string;
}
