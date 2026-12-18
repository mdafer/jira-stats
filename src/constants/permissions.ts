import { TABS, type TabType } from './theme';

export const ROLES = ['admin', 'hr', 'member'] as const;
export type Role = typeof ROLES[number];

export const ROLE_LABELS: Record<Role, string> = {
    admin: 'Admin',
    hr: 'HR',
    member: 'Member',
};

export const ROLE_SUMMARIES: Record<Role, string> = {
    admin: 'Full access: Jira dashboards, Settings, all time-off data and rules, and user accounts.',
    hr: 'Manages time off for everyone: entries, members, rules, carry-over, closing years, reports and the change log. No Jira dashboards, no accounts.',
    member: 'Sees the Jira dashboards and their own time off, balances, sick leave and the rules. Cannot change anything in Time Off.',
};

/** Sidebar tabs each role can open (also enforced by the API). */
const JIRA_TABS: TabType[] = [TABS.OVERVIEW, TABS.SPRINTS, TABS.DEVS, TABS.TASKS, TABS.IDLE_TIME, TABS.TIMELINE, TABS.REPORTS];

export const TABS_BY_ROLE: Record<Role, TabType[]> = {
    admin: [...JIRA_TABS, TABS.TIME_OFF, TABS.USERS, TABS.SETTINGS],
    hr: [TABS.TIME_OFF],
    member: [...JIRA_TABS, TABS.TIME_OFF],
};

export const canSeeJira = (role: Role) => role !== 'hr';
export const canManageTimeOff = (role: Role) => role === 'admin' || role === 'hr';
export const canManageUsers = (role: Role) => role === 'admin';

/** The permission matrix shown on the Users page. */
export const PERMISSION_MATRIX: { area: string; admin: string; hr: string; member: string }[] = [
    { area: 'Jira dashboards (Overview, Sprints, Developers, Tasks, Idle Time, Epic Timeline, Reports)', admin: 'View & refresh', hr: '—', member: 'View & refresh' },
    { area: 'Settings (Jira cache, work schedule)', admin: 'Full', hr: '—', member: '—' },
    { area: 'Time off entries (annual, sick, personal…)', admin: 'Everyone: add / edit / delete', hr: 'Everyone: add / edit / delete', member: 'Own: view only' },
    { area: 'Annual leave balances & sick-leave coverage', admin: 'Everyone', hr: 'Everyone', member: 'Own only' },
    { area: 'Medical reports on sick leave', admin: 'Everyone', hr: 'Everyone', member: 'Own only' },
    { area: 'Members (start/leaving dates, policy, opening balance)', admin: 'Manage', hr: 'Manage', member: '—' },
    { area: 'Carry-over exceptions, closing / reopening years', admin: 'Manage', hr: 'Manage', member: 'See effect on own balance' },
    { area: 'Rules (Lebanese / custom tiers, carry-over cap, public holidays)', admin: 'View & edit', hr: 'View & edit', member: 'View' },
    { area: 'Exports (team report, sick-leave report, CSV)', admin: 'Yes', hr: 'Yes', member: '—' },
    { area: 'Change log', admin: 'Time off + account changes', hr: 'Time off changes', member: '—' },
    { area: 'User accounts (create, roles, disable, reset passwords)', admin: 'Manage', hr: '—', member: '—' },
];
