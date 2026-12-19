import React, { useState, useEffect, useCallback } from 'react';
import { useJiraData } from './hooks/useJiraData';
import type { TabType } from './constants/theme';
import { TABS } from './constants/theme';
import { TABS_BY_ROLE, canSeeJira } from './constants/permissions';
import Sidebar from './components/Sidebar';
import Overview from './components/Overview';
import DeveloperTable from './components/DeveloperTable';
import SprintView from './components/SprintView';
import IssueExplorer from './components/IssueExplorer';
import LoadingScreen from './components/LoadingScreen';
import ErrorMessage from './components/ErrorMessage';
import SettingsView from './components/SettingsView';

import IdleTimeView from './components/IdleTimeView';
import EpicTimeline from './components/EpicTimeline';
import ReportsView from './components/ReportsView';
import TimeOffView from './components/TimeOffView';
import UsersView from './components/UsersView';

import { useSettings } from './hooks/useSettings';
import AuthGate from './auth/AuthGate';
import { useAuth } from './auth/AuthContext';

const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const allowedTabs = TABS_BY_ROLE[user.role];
  const jiraAllowed = canSeeJira(user.role);
  const { data, loading, refreshing, error, metrics, refresh, refreshByIds, cacheMetadata, clearCache } = useJiraData(jiraAllowed);
  const { settings, holidays, updateWorkDays, refreshHolidays, error: settingsError } = useSettings(user.role === 'admin');

  /** A tab from the URL is only honoured if this role may open it. */
  const allowedOr = useCallback(
    (tab: string | null | undefined): TabType => (allowedTabs.includes(tab as TabType) ? (tab as TabType) : allowedTabs[0]),
    [allowedTabs],
  );

  // Initialize state from URL
  const [activeTab, setActiveTabState] = useState<TabType>(() => allowedOr(new URLSearchParams(window.location.search).get('tab')));

  const [sprintToView, setSprintToView] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('sprint');
  });

  const [userToFilter, setUserToFilter] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('user');
  });

  // Sync state to URL
  const updateUrl = useCallback((tab: TabType, sprint: string | null, user: string | null) => {
    const params = new URLSearchParams();
    params.set('tab', tab);
    if (sprint) params.set('sprint', sprint);
    if (user) params.set('user', user);

    const newUrl = `${window.location.pathname}?${params.toString()}`;
    if (window.location.search !== `?${params.toString()}`) {
      window.history.pushState({ tab, sprint, user }, '', newUrl);
    }
  }, []);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state;
      if (state) {
        setActiveTabState(allowedOr(state.tab));
        setSprintToView(state.sprint || null);
        setUserToFilter(state.user || null);
      } else {
        // Fallback to URL params if no state
        const params = new URLSearchParams(window.location.search);
        setActiveTabState(allowedOr(params.get('tab')));
        setSprintToView(params.get('sprint'));
        setUserToFilter(params.get('user'));
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [allowedOr]);

  const setActiveTab = (tab: TabType) => {
    setActiveTabState(tab);
    // When switching tabs normally, we might want to clear sprint/user filters
    // unless we're going to the sprints tab which might already have them set
    if (tab !== TABS.SPRINTS) {
      setSprintToView(null);
      setUserToFilter(null);
      updateUrl(tab, null, null);
    } else {
      updateUrl(tab, sprintToView, userToFilter);
    }
  };

  const handleNavigateToSprint = (sprintName: string, userName?: string | null) => {
    const user = userName || null;
    setSprintToView(sprintName);
    setUserToFilter(user);
    setActiveTabState(TABS.SPRINTS);
    updateUrl(TABS.SPRINTS, sprintName, user);
  };

  const handleUserSelectInSprint = (user: string | null) => {
    setUserToFilter(user);
    updateUrl(TABS.SPRINTS, sprintToView, user);
  };

  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <div className="dashboard-container">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tabs={allowedTabs}
      />

      <main className="main-content">
        <header className="dashboard-header">
          <div className="header-content">
            <div>
              <h1 className="page-title">{import.meta.env.VITE_PROJECT_TITLE || 'Jira Stats'}</h1>
              {jiraAllowed && <p className="project-subtitle">Project: AM (Modernization)</p>}
            </div>
            {jiraAllowed && (
              <div className="connection-badge card glass-morphism">
                <div className="status-dot"></div>
                <span>Connected to Atlassian</span>
              </div>
            )}
          </div>
        </header>

        {error && jiraAllowed && activeTab !== TABS.TIME_OFF && activeTab !== TABS.USERS && <ErrorMessage message={error} />}

        {activeTab === TABS.TIME_OFF ? (
          <TimeOffView
            data={data}
            workDays={settings.workDays}
            onHolidaysChanged={refreshHolidays}
            onUpdateWorkDays={user.role === 'admin' ? updateWorkDays : undefined}
          />
        ) : activeTab === TABS.USERS ? (
          <UsersView />
        ) : activeTab === TABS.SETTINGS ? (
          <SettingsView
            cacheMetadata={cacheMetadata}
            refreshing={refreshing}
            onRefresh={() => refresh(true)}
            onClearCache={clearCache}
            workDays={settings.workDays}
            onUpdateWorkDays={updateWorkDays}
            workDaysError={settingsError}
          />
        ) : (
          metrics && (
            <>
              {activeTab === TABS.OVERVIEW && <Overview metrics={metrics} onNavigateToSprint={handleNavigateToSprint} />}
              {activeTab === TABS.DEVS && <DeveloperTable metrics={metrics} data={data} onNavigateToSprint={handleNavigateToSprint} />}
              {activeTab === TABS.SPRINTS && <SprintView data={data} metrics={metrics} initialSprint={sprintToView} initialUser={userToFilter} workDays={settings.workDays} holidays={holidays} onSprintSelect={handleNavigateToSprint} onUserSelect={handleUserSelectInSprint} />}
              {activeTab === TABS.TASKS && <IssueExplorer data={data} />}
              {activeTab === TABS.IDLE_TIME && <IdleTimeView data={data} onNavigateToSprint={handleNavigateToSprint} workDays={settings.workDays} holidays={holidays} />}
              {activeTab === TABS.TIMELINE && <EpicTimeline data={data} onNavigateToSprint={handleNavigateToSprint} />}
              {activeTab === TABS.REPORTS && <ReportsView data={data} workDays={settings.workDays} holidays={holidays} onRefreshIds={refreshByIds} refreshing={refreshing} />}
            </>
          )
        )}
      </main>

      <style>{`
        .animate-spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

const App: React.FC = () => (
  <AuthGate>
    <Dashboard />
  </AuthGate>
);

export default App;
