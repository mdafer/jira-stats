import React, { useState } from 'react';
import {
    Users,
    BarChart3,
    LayoutDashboard,
    Layers,
    CheckCircle2,
    Settings,
    Clock,
    GanttChartSquare,
    FileText,
    Plane,
    ShieldCheck,
    LogOut,
    KeyRound,
    type LucideIcon,
} from 'lucide-react';
import type { TabType } from '../constants/theme';
import { TABS } from '../constants/theme';
import { ROLE_LABELS } from '../constants/permissions';
import { useAuth } from '../auth/AuthContext';
import { ChangePasswordForm } from '../auth/AuthScreens';

interface SidebarProps {
    activeTab: TabType;
    setActiveTab: (tab: TabType) => void;
    /** Tabs the signed-in user's role may open, in display order. */
    tabs: TabType[];
}

const TAB_META: Record<TabType, { label: string; icon: LucideIcon }> = {
    [TABS.OVERVIEW]: { label: 'Overview', icon: LayoutDashboard },
    [TABS.SPRINTS]: { label: 'Sprints', icon: Layers },
    [TABS.DEVS]: { label: 'Developers', icon: Users },
    [TABS.TASKS]: { label: 'Task Explorer', icon: CheckCircle2 },
    [TABS.IDLE_TIME]: { label: 'Idle Time', icon: Clock },
    [TABS.TIMELINE]: { label: 'Epic Timeline', icon: GanttChartSquare },
    [TABS.REPORTS]: { label: 'Reports', icon: FileText },
    [TABS.TIME_OFF]: { label: 'Time Off', icon: Plane },
    [TABS.USERS]: { label: 'Users', icon: ShieldCheck },
    [TABS.SETTINGS]: { label: 'Settings', icon: Settings },
};

const footerButton: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    background: 'none',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '0.8rem',
    padding: '0.35rem 0',
};

const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, tabs }) => {
    const { user, logout, setUser } = useAuth();
    const [changingPassword, setChangingPassword] = useState(false);

    return (
        <aside className="sidebar" style={{ justifyContent: 'space-between' }}>
            <div>
                <h2 style={{ fontSize: '1.5rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <BarChart3 color="#6366f1" /> JiraStats
                </h2>
                <nav>
                    {tabs.map(tab => {
                        const { label, icon: Icon } = TAB_META[tab];
                        return (
                            <div key={tab} className={`nav-item ${activeTab === tab ? 'active' : ''}`} onClick={() => setActiveTab(tab)}>
                                <Icon size={18} /> {label}
                            </div>
                        );
                    })}
                </nav>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{user.displayName}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    {user.username} · {ROLE_LABELS[user.role]}
                </div>
                <button type="button" style={footerButton} onClick={() => setChangingPassword(true)}>
                    <KeyRound size={14} /> Change password
                </button>
                <button type="button" style={footerButton} onClick={logout}>
                    <LogOut size={14} /> Sign out
                </button>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.5rem', opacity: 0.7 }}>
                    v{__APP_VERSION__}
                </div>
            </div>

            {changingPassword && (
                <div
                    style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}
                    onClick={() => setChangingPassword(false)}
                >
                    <div className="glass-morphism" style={{ width: '100%', maxWidth: 400, padding: '1.75rem' }} onClick={e => e.stopPropagation()}>
                        <ChangePasswordForm
                            forced={false}
                            onDone={u => { setUser(u); setChangingPassword(false); }}
                            onCancel={() => setChangingPassword(false)}
                        />
                    </div>
                </div>
            )}
        </aside>
    );
};

export default Sidebar;
