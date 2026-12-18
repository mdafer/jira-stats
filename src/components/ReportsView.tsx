import React, { useMemo, useState } from 'react';
import { FileText, Download, RefreshCw } from 'lucide-react';
import type { JiraTask } from '../types/jira';
import { round1dec, workDayDurationFromIntervals } from '../utils/dateUtils';
import {
    Document,
    Packer,
    Paragraph,
    HeadingLevel,
    Table,
    TableRow,
    TableCell,
    TextRun,
    WidthType,
    BorderStyle,
} from 'docx';
import { saveAs } from 'file-saver';

const REPORT_FONT = 'Calibri';

interface ReportsViewProps {
    data: JiraTask[];
    workDays: number[];
    /** Public holiday dates: not counted as working days. */
    holidays: ReadonlySet<string>;
    onRefreshIds: (ids: string[]) => Promise<void>;
    refreshing: boolean;
}

const ACTIVE_STATUS_KEYWORDS = ['in progress', 'in development'];
const isActiveStatus = (status: string) => {
    const s = status.toLowerCase();
    return ACTIVE_STATUS_KEYWORDS.some(k => s.includes(k));
};

const isSubtaskTask = (task: JiraTask): boolean => {
    if (typeof task.IsSubtask === 'boolean') return task.IsSubtask;
    return (task.Type || '').toLowerCase().includes('sub');
};

const parentLabel = (task: JiraTask): string => {
    const name = task.ParentName || task.Epic || '';
    if (task.ParentID && name) return `${task.ParentID} · ${name}`;
    if (task.ParentID) return task.ParentID;
    return name || '–';
};

const COLUMN_KEYS = ['id', 'name', 'epic', 'status', 'points', 'timeSpent', 'firstActive', 'lastActive'] as const;
type ColumnKey = typeof COLUMN_KEYS[number];

const COLUMN_LABELS: Record<ColumnKey, string> = {
    id: 'Task ID',
    name: 'Name',
    epic: 'Epic',
    status: 'Status',
    points: 'Story Points',
    timeSpent: 'Time Spent (work days)',
    firstActive: 'First Active',
    lastActive: 'Last Active',
};
// For subtasks, the "epic" column is repurposed as Parent Task.
const SUBTASK_COLUMN_LABELS: Record<ColumnKey, string> = {
    ...COLUMN_LABELS,
    epic: 'Parent Task',
};

interface TaskRow {
    task: JiraTask;
    timeSpentDays: number;
    firstActive: number;
    lastActive: number;
}

interface DevSection {
    dev: string;
    tasks: TaskRow[];
    subtasks: TaskRow[];
}

const toIsoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfMonthIso = () => {
    const d = new Date();
    return toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1));
};
const todayIso = () => toIsoDate(new Date());
const formatDateShort = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const inputStyle: React.CSSProperties = {
    background: '#0f172a',
    border: '1px solid var(--border)',
    color: 'white',
    padding: '0.5rem 0.75rem',
    borderRadius: '8px',
    fontSize: '0.85rem',
    colorScheme: 'dark',
};

const ReportsView: React.FC<ReportsViewProps> = ({ data, workDays, holidays, onRefreshIds, refreshing }) => {
    const [from, setFrom] = useState(startOfMonthIso());
    const [to, setTo] = useState(todayIso());
    const [columns, setColumns] = useState<Set<ColumnKey>>(new Set(COLUMN_KEYS));
    const [includeSubtasks, setIncludeSubtasks] = useState(true);
    const [exporting, setExporting] = useState(false);

    const fromMs = useMemo(() => {
        const d = new Date(from);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
    }, [from]);
    const toMs = useMemo(() => {
        const d = new Date(to);
        d.setHours(23, 59, 59, 999);
        return d.getTime();
    }, [to]);

    const sections: DevSection[] = useMemo(() => {
        if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) return [];

        const byDev = new Map<string, Map<string, { task: JiraTask; intervals: { start: number; end: number }[] }>>();

        for (const task of data) {
            for (const stage of task.Stages || []) {
                if (!isActiveStatus(stage.status)) continue;
                const dev = stage.assignee;
                if (!dev || dev === 'Unassigned') continue;
                const sStart = new Date(stage.start).getTime();
                const sEnd = new Date(stage.end).getTime();
                const clipStart = Math.max(sStart, fromMs);
                const clipEnd = Math.min(sEnd, toMs);
                if (clipStart >= clipEnd) continue;

                if (!byDev.has(dev)) byDev.set(dev, new Map());
                const taskMap = byDev.get(dev)!;
                if (!taskMap.has(task.ID)) taskMap.set(task.ID, { task, intervals: [] });
                taskMap.get(task.ID)!.intervals.push({ start: clipStart, end: clipEnd });
            }
        }

        return Array.from(byDev.entries())
            .map(([dev, taskMap]) => {
                const allRows: TaskRow[] = Array.from(taskMap.values()).map(({ task, intervals }) => {
                    const firstActive = Math.min(...intervals.map(i => i.start));
                    const lastActive = Math.max(...intervals.map(i => i.end));
                    return {
                        task,
                        timeSpentDays: round1dec(workDayDurationFromIntervals(intervals, workDays, holidays)),
                        firstActive,
                        lastActive,
                    };
                }).sort((a, b) => a.firstActive - b.firstActive);

                const tasks = allRows.filter(r => !isSubtaskTask(r.task));
                const subtasks = allRows.filter(r => isSubtaskTask(r.task));
                return { dev, tasks, subtasks };
            })
            .filter(s => s.tasks.length > 0 || (includeSubtasks && s.subtasks.length > 0))
            .sort((a, b) => a.dev.localeCompare(b.dev));
    }, [data, fromMs, toMs, workDays, holidays, includeSubtasks]);

    const totalTasks = sections.reduce((s, sec) => s + sec.tasks.length, 0);
    const totalSubtasks = sections.reduce((s, sec) => s + sec.subtasks.length, 0);

    const visibleTaskIds = useMemo(() => {
        const ids = new Set<string>();
        for (const section of sections) {
            for (const row of section.tasks) ids.add(row.task.ID);
            if (includeSubtasks) {
                for (const row of section.subtasks) ids.add(row.task.ID);
            }
        }
        return Array.from(ids);
    }, [sections, includeSubtasks]);

    const handleRefreshVisible = async () => {
        if (visibleTaskIds.length === 0 || refreshing) return;
        await onRefreshIds(visibleTaskIds);
    };

    const toggleColumn = (key: ColumnKey) => {
        setColumns(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const cellText = (row: TaskRow, key: ColumnKey, kind: 'task' | 'subtask'): string => {
        switch (key) {
            case 'id': return row.task.ID;
            case 'name': return row.task.Name;
            case 'epic': return kind === 'subtask' ? parentLabel(row.task) : (row.task.Epic || '–');
            case 'status': return row.task.Status;
            case 'points': return row.task.StoryPoints ? String(row.task.StoryPoints) : '–';
            case 'timeSpent': return `${row.timeSpentDays} d`;
            case 'firstActive': return formatDateShort(row.firstActive);
            case 'lastActive': return formatDateShort(row.lastActive);
        }
    };

    const orderedColumns = COLUMN_KEYS.filter(k => columns.has(k));

    const exportWord = async () => {
        if (sections.length === 0 || columns.size === 0) return;
        setExporting(true);
        try {
            const headerCell = (text: string) =>
                new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text, bold: true, size: 20, font: REPORT_FONT })] })],
                    shading: { fill: 'E2E8F0' },
                });

            const dataCell = (text: string) =>
                new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text, size: 20, font: REPORT_FONT })] })],
                });

            const borders = {
                top: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                left: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                right: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: 'CBD5E1' },
                insideVertical: { style: BorderStyle.SINGLE, size: 2, color: 'CBD5E1' },
            };

            const buildTable = (rows: TaskRow[], kind: 'task' | 'subtask') => {
                const labels = kind === 'subtask' ? SUBTASK_COLUMN_LABELS : COLUMN_LABELS;
                const headerRow = new TableRow({
                    tableHeader: true,
                    children: orderedColumns.map(k => headerCell(labels[k])),
                });
                const bodyRows = rows.map(row =>
                    new TableRow({
                        children: orderedColumns.map(k => dataCell(cellText(row, k, kind))),
                    }),
                );
                return new Table({
                    width: { size: 100, type: WidthType.PERCENTAGE },
                    rows: [headerRow, ...bodyRows],
                    borders,
                });
            };

            const docChildren: (Paragraph | Table)[] = [];

            docChildren.push(
                new Paragraph({
                    heading: HeadingLevel.HEADING_1,
                    children: [new TextRun({ text: 'Developer Activity Report', font: REPORT_FONT })],
                }),
                new Paragraph({
                    children: [
                        new TextRun({ text: 'Range: ', bold: true, font: REPORT_FONT }),
                        new TextRun({ text: `${formatDateShort(fromMs)} – ${formatDateShort(toMs)}`, font: REPORT_FONT }),
                    ],
                }),
                new Paragraph({
                    children: [
                        new TextRun({ text: 'Activity counted: ', bold: true, font: REPORT_FONT }),
                        new TextRun({ text: 'In Progress / In Development (Code Review and Ready for QA excluded).', font: REPORT_FONT }),
                    ],
                }),
                new Paragraph({
                    children: [
                        new TextRun({ text: 'Developers: ', bold: true, font: REPORT_FONT }),
                        new TextRun({ text: `${sections.length}`, font: REPORT_FONT }),
                        new TextRun({ text: '   ·   ', font: REPORT_FONT }),
                        new TextRun({ text: 'Tasks: ', bold: true, font: REPORT_FONT }),
                        new TextRun({ text: `${totalTasks}`, font: REPORT_FONT }),
                        ...(includeSubtasks ? [
                            new TextRun({ text: '   ·   ', font: REPORT_FONT }),
                            new TextRun({ text: 'Subtasks: ', bold: true, font: REPORT_FONT }),
                            new TextRun({ text: `${totalSubtasks}`, font: REPORT_FONT }),
                        ] : []),
                    ],
                }),
                new Paragraph({ text: '' }),
            );

            for (const section of sections) {
                const taskCount = section.tasks.length;
                const subCount = section.subtasks.length;
                const headerBits = [
                    `${taskCount} task${taskCount === 1 ? '' : 's'}`,
                    includeSubtasks ? `${subCount} subtask${subCount === 1 ? '' : 's'}` : null,
                ].filter(Boolean).join(' · ');

                docChildren.push(
                    new Paragraph({
                        heading: HeadingLevel.HEADING_2,
                        children: [new TextRun({ text: `${section.dev} — ${headerBits}`, font: REPORT_FONT })],
                    }),
                );

                if (taskCount > 0) {
                    docChildren.push(
                        new Paragraph({
                            heading: HeadingLevel.HEADING_3,
                            children: [new TextRun({ text: 'Tasks', bold: true, font: REPORT_FONT })],
                        }),
                        buildTable(section.tasks, 'task'),
                        new Paragraph({ text: '' }),
                    );
                }

                if (includeSubtasks && subCount > 0) {
                    docChildren.push(
                        new Paragraph({
                            heading: HeadingLevel.HEADING_3,
                            children: [new TextRun({ text: 'Subtasks', bold: true, font: REPORT_FONT })],
                        }),
                        buildTable(section.subtasks, 'subtask'),
                        new Paragraph({ text: '' }),
                    );
                }
            }

            const doc = new Document({
                creator: 'Jira Stats',
                title: 'Developer Activity Report',
                styles: {
                    default: {
                        document: { run: { font: REPORT_FONT } },
                    },
                },
                sections: [{ children: docChildren }],
            });

            const blob = await Packer.toBlob(doc);
            saveAs(blob, `activity-report-${from}-to-${to}.docx`);
        } finally {
            setExporting(false);
        }
    };

    const noColumns = columns.size === 0;
    const noData = sections.length === 0;

    const renderTable = (rows: TaskRow[], kind: 'task' | 'subtask') => {
        const labels = kind === 'subtask' ? SUBTASK_COLUMN_LABELS : COLUMN_LABELS;
        return (
            <div className="table-container">
                <table>
                    <thead>
                        <tr>
                            {orderedColumns.map(k => (
                                <th key={k}>{labels[k]}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.task.ID}>
                                {orderedColumns.map(k => (
                                    <td key={k} style={k === 'id' ? { whiteSpace: 'nowrap', fontWeight: 600 } : k === 'name' ? { maxWidth: '360px' } : undefined}>
                                        {k === 'id' ? (
                                            <a href={row.task.Link} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', textDecoration: 'none' }}>
                                                {row.task.ID}
                                            </a>
                                        ) : (
                                            cellText(row, k, kind)
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    };

    return (
        <div className="card glass-morphism">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                <FileText color="#6366f1" />
                <h3 style={{ margin: 0 }}>Developer Activity Report</h3>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
                Tasks each developer was actively working on (status In Progress / In Development) during the chosen range.
                Code Review and Ready for QA do not count.
            </p>

            {/* Controls */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-end', marginBottom: '1.5rem' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    From
                    <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} style={inputStyle} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    To
                    <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} style={inputStyle} />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)', userSelect: 'none', cursor: 'pointer' }}>
                    <input
                        type="checkbox"
                        checked={includeSubtasks}
                        onChange={e => setIncludeSubtasks(e.target.checked)}
                        style={{ accentColor: 'var(--primary)', width: 16, height: 16, cursor: 'pointer' }}
                    />
                    Include subtasks
                </label>
                <button
                    onClick={handleRefreshVisible}
                    disabled={refreshing || noData}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        background: (refreshing || noData) ? 'var(--border)' : 'rgba(99,102,241,0.18)',
                        color: 'white',
                        border: '1px solid rgba(99,102,241,0.5)',
                        padding: '0.6rem 1rem',
                        borderRadius: '8px',
                        fontWeight: 600,
                        cursor: (refreshing || noData) ? 'not-allowed' : 'pointer',
                        fontSize: '0.85rem',
                        marginLeft: 'auto',
                    }}
                    title={noData ? 'No tasks in selected range' : `Re-fetch ${visibleTaskIds.length} task${visibleTaskIds.length === 1 ? '' : 's'} from Jira (status, epic, title, stages, points, …)`}
                >
                    <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
                    {refreshing ? 'Refreshing…' : `Refresh ${visibleTaskIds.length} task${visibleTaskIds.length === 1 ? '' : 's'}`}
                </button>
                <button
                    onClick={exportWord}
                    disabled={exporting || noData || noColumns}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        background: (exporting || noData || noColumns) ? 'var(--border)' : 'var(--primary)',
                        color: 'white',
                        border: 'none',
                        padding: '0.6rem 1rem',
                        borderRadius: '8px',
                        fontWeight: 600,
                        cursor: (exporting || noData || noColumns) ? 'not-allowed' : 'pointer',
                        fontSize: '0.85rem',
                    }}
                    title={noColumns ? 'Select at least one column' : noData ? 'No activity in selected range' : 'Export to Word (.docx)'}
                >
                    <Download size={16} />
                    {exporting ? 'Generating…' : 'Export to Word'}
                </button>
            </div>

            {/* Column selector */}
            <div style={{ marginBottom: '1.5rem' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                    Columns <span style={{ opacity: 0.7 }}>(for subtasks, "Epic" becomes "Parent Task")</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    {COLUMN_KEYS.map(key => {
                        const checked = columns.has(key);
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => toggleColumn(key)}
                                style={{
                                    fontSize: '0.75rem',
                                    color: checked ? 'white' : 'var(--text-muted)',
                                    background: checked ? 'rgba(99,102,241,0.18)' : 'rgba(255,255,255,0.04)',
                                    border: `1px solid ${checked ? 'rgba(99,102,241,0.5)' : 'var(--border)'}`,
                                    borderRadius: '999px',
                                    padding: '0.3rem 0.75rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    transition: 'all 0.15s',
                                }}
                            >
                                <span
                                    style={{
                                        width: 10,
                                        height: 10,
                                        borderRadius: 2,
                                        border: '1px solid var(--border)',
                                        background: checked ? 'var(--primary)' : 'transparent',
                                        flexShrink: 0,
                                    }}
                                />
                                {COLUMN_LABELS[key]}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Summary */}
            <div style={{ display: 'flex', gap: '1.5rem', marginBottom: '1.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                <span>Developers: <strong style={{ color: 'white' }}>{sections.length}</strong></span>
                <span>Tasks: <strong style={{ color: 'white' }}>{totalTasks}</strong></span>
                {includeSubtasks && (
                    <span>Subtasks: <strong style={{ color: 'white' }}>{totalSubtasks}</strong></span>
                )}
            </div>

            {/* Preview */}
            {noData ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', background: 'rgba(15,23,42,0.4)', borderRadius: '8px' }}>
                    No active development found in this range.
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
                    {sections.map(section => (
                        <div key={section.dev}>
                            <h4 style={{ margin: '0 0 0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                {section.dev}
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                                    · {section.tasks.length} task{section.tasks.length === 1 ? '' : 's'}
                                    {includeSubtasks && ` · ${section.subtasks.length} subtask${section.subtasks.length === 1 ? '' : 's'}`}
                                </span>
                            </h4>

                            {section.tasks.length > 0 && (
                                <div style={{ marginBottom: includeSubtasks && section.subtasks.length > 0 ? '1.25rem' : 0 }}>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.4rem' }}>Tasks</div>
                                    {renderTable(section.tasks, 'task')}
                                </div>
                            )}

                            {includeSubtasks && section.subtasks.length > 0 && (
                                <div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.4rem' }}>Subtasks</div>
                                    {renderTable(section.subtasks, 'subtask')}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ReportsView;
