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
import Papa from 'papaparse';
import { saveAs } from 'file-saver';
import type { TimeOffData } from '../services/timeOffService';
import { formatEntryDates, summarizeByMember, typesInUse } from './timeOffUtils';
import { POLICY_LABELS, SICK_TYPE, sickTierLabel } from './leavePolicy';
import { computeBalanceRows, computeSickRows } from '../components/timeoff/context';

const REPORT_FONT = 'Calibri';

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const run = (text: string, opts: { bold?: boolean; size?: number; italics?: boolean } = {}) =>
    new TextRun({ text, font: REPORT_FONT, bold: opts.bold, size: opts.size, italics: opts.italics });

const para = (...runs: TextRun[]) => new Paragraph({ children: runs });
const small = (text: string) => para(run(text, { size: 18, italics: true }));
const spacer = () => new Paragraph({ text: '' });
const h1 = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(text)] });
const h2 = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(text)] });
const h3 = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [run(text, { bold: true })] });

const headerCell = (text: string) =>
    new TableCell({
        children: [new Paragraph({ children: [run(text, { bold: true, size: 20 })] })],
        shading: { fill: 'E2E8F0' },
    });

const dataCell = (text: string, bold = false) =>
    new TableCell({ children: [new Paragraph({ children: [run(text, { bold, size: 20 })] })] });

const borders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
    left: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
    right: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: 'CBD5E1' },
    insideVertical: { style: BorderStyle.SINGLE, size: 2, color: 'CBD5E1' },
};

const table = (header: string[], rows: string[][], boldLastRow = false) =>
    new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders,
        rows: [
            new TableRow({ tableHeader: true, children: header.map(headerCell) }),
            ...rows.map((r, i) =>
                new TableRow({ children: r.map(c => dataCell(c, boldLastRow && i === rows.length - 1)) }),
            ),
        ],
    });

const save = async (children: (Paragraph | Table)[], title: string, filename: string) => {
    const doc = new Document({
        creator: 'Jira Stats',
        title,
        styles: { default: { document: { run: { font: REPORT_FONT } } } },
        sections: [{ children }],
    });
    saveAs(await Packer.toBlob(doc), filename);
};

// ---------- sections ----------

const annualSection = (data: TimeOffData, year: number): (Paragraph | Table)[] => {
    const rows = computeBalanceRows(data, year).filter(r => r.balance);
    if (rows.length === 0) return [];
    const exceptions = rows.filter(r => r.balance!.carryOutOverride || r.balance!.carriedInOverride);
    const out: (Paragraph | Table)[] = [
        h2('Annual leave balances'),
        small(`Working days. Prorated from start date and at tier changes. Unused days carry into ${year + 1} up to ${num(data.settings.carryoverCap)} days unless an exception (*) applies.`),
        table(
            ['Member', 'Policy', 'Start date', 'Entitlement', 'Carried in', 'Taken', 'Booked (TBD)', 'Remaining', `Carries to ${year + 1}`],
            rows.map(({ member, balance: b }) => [
                member.name,
                POLICY_LABELS[member.policy],
                fmtDate(member.startDate),
                `${num(b!.entitlement.days)}${b!.entitlement.prorated ? ' (prorated)' : ''}`,
                `${num(b!.carriedIn)}${b!.carriedInOverride ? ' *' : ''}`,
                num(b!.taken),
                num(b!.booked),
                num(b!.remaining),
                `${num(b!.carryOut)}${b!.carryOutOverride ? ' *' : ''}`,
            ]),
        ),
    ];
    if (exceptions.length) {
        out.push(spacer(), h3('Carry-over exceptions'));
        for (const { member, balance: b } of exceptions) {
            if (b!.carriedInOverride) out.push(para(run(`${member.name} — ${year - 1} → ${year}: `, { bold: true }), run(`${num(b!.carriedInOverride.days)} days. ${b!.carriedInOverride.note}`)));
            if (b!.carryOutOverride) out.push(para(run(`${member.name} — ${year} → ${year + 1}: `, { bold: true }), run(`${num(b!.carryOutOverride.days)} days (default ${num(b!.carryOutDefault)}). ${b!.carryOutOverride.note}`)));
        }
    }
    out.push(spacer());
    return out;
};

const sickSummarySection = (data: TimeOffData, year: number): (Paragraph | Table)[] => {
    const rows = computeSickRows(data, year).filter(r => r.summary.total > 0);
    if (rows.length === 0) return [h2('Sick leave'), para(run(`No sick leave recorded for ${year}.`)), spacer()];
    const sum = (f: (r: typeof rows[number]) => number) => num(rows.reduce((s, r) => s + f(r), 0));
    return [
        h2('Sick leave'),
        small('Working days, per calendar year. Coverage by each member\'s policy and service on the first day of each sick leave.'),
        table(
            ['Member', 'Policy', 'Sick days', 'Full pay', 'Half pay', 'Unpaid', 'Medical reports missing'],
            [
                ...rows.map(({ member, summary: s }) => [
                    member.name, POLICY_LABELS[member.policy], num(s.total), num(s.fullPay), num(s.halfPay), num(s.unpaid), String(s.missingReports),
                ]),
                ['Team total', '', sum(r => r.summary.total), sum(r => r.summary.fullPay), sum(r => r.summary.halfPay), sum(r => r.summary.unpaid), sum(r => r.summary.missingReports)],
            ],
            true,
        ),
        spacer(),
    ];
};

// ---------- exports ----------

/** Word report for the whole team: balances, time off by type, sick leave, then each member's entries. */
export const exportTimeOffWord = async (data: TimeOffData, year: number) => {
    const entries = data.entries.filter(e => e.year === year);
    const summaries = summarizeByMember(entries);
    const types = typesInUse(entries, data.types);
    const teamTotal = summaries.reduce((s, m) => s + m.total, 0);
    const sum = (pick: (m: typeof summaries[number]) => number) => num(summaries.reduce((s, m) => s + pick(m), 0));

    const children: (Paragraph | Table)[] = [
        h1(`Team Time Off — ${year}`),
        para(
            run('Generated: ', { bold: true }), run(today()),
            run('   ·   '), run('Members with time off: ', { bold: true }), run(String(summaries.length)),
            run('   ·   '), run('Total days off: ', { bold: true }), run(num(teamTotal)),
        ),
        small('"Dates TBD" are days booked for the year whose exact dates are not known yet.'),
        spacer(),
        ...annualSection(data, year),
    ];

    if (summaries.length) {
        children.push(
            h2('Time off by type'),
            table(
                ['Member', ...types, 'Scheduled', 'Dates TBD', 'Total'],
                [
                    ...summaries.map(m => [m.member, ...types.map(t => num(m.byType[t] || 0)), num(m.scheduled), num(m.unscheduled), num(m.total)]),
                    ['Team total', ...types.map(t => sum(m => m.byType[t] || 0)), sum(m => m.scheduled), sum(m => m.unscheduled), sum(m => m.total)],
                ],
                true,
            ),
            spacer(),
        );
    }

    children.push(...sickSummarySection(data, year));

    for (const m of summaries) {
        children.push(
            h2(`${m.member} — ${num(m.total)} day${m.total === 1 ? '' : 's'}`),
            table(
                ['Dates', 'Type', 'Days', 'Note'],
                m.entries.map(e => [
                    formatEntryDates(e),
                    e.type === SICK_TYPE ? `${e.type} (report: ${e.medicalReport ? 'yes' : 'MISSING'})` : e.type,
                    num(e.days),
                    e.note || '–',
                ]),
            ),
            spacer(),
        );
    }

    await save(children, `Team Time Off ${year}`, `time-off-${year}.docx`);
};

/** Sick-leave report: pay coverage per member and per sick leave, with medical report status. */
export const exportSickLeaveWord = async (data: TimeOffData, year: number) => {
    const rows = computeSickRows(data, year).filter(r => r.summary.total > 0);
    const children: (Paragraph | Table)[] = [
        h1(`Sick Leave Report — ${year}`),
        para(run('Generated: ', { bold: true }), run(today())),
        spacer(),
        ...sickSummarySection(data, year),
    ];
    for (const { member, rules, summary } of rows) {
        const tier = rules.sickTiers[summary.currentTierIndex];
        children.push(
            h2(member.name),
            para(
                run('Start date: ', { bold: true }), run(fmtDate(member.startDate)),
                run('   ·   '), run('Policy: ', { bold: true }), run(POLICY_LABELS[member.policy]),
                run('   ·   '), run('Current tier: ', { bold: true }), run(sickTierLabel(rules.sickTiers, summary.currentTierIndex)),
            ),
            para(
                run('Remaining this year: ', { bold: true }),
                run(`${num(summary.fullPayRemaining)} of ${num(tier.fullPayDays)} full-pay days, ${num(summary.halfPayRemaining)} of ${num(tier.halfPayDays)} half-pay days`),
            ),
            table(
                ['Dates', 'Days', 'Tier at the time', 'Full pay', 'Half pay', 'Unpaid', 'Medical report', 'Note'],
                summary.allocations.map(a => [
                    formatEntryDates(a.entry),
                    num(a.entry.days),
                    sickTierLabel(rules.sickTiers, a.tierIndex),
                    num(a.fullPay),
                    num(a.halfPay),
                    num(a.unpaid),
                    a.entry.medicalReport ? (a.entry.medicalReportRef || 'Received') : 'MISSING',
                    a.entry.note || '–',
                ]),
            ),
            spacer(),
        );
    }
    await save(children, `Sick Leave Report ${year}`, `sick-leave-${year}.docx`);
};

/** CSV: one row per entry, for spreadsheets / payroll. */
export const exportTimeOffCsv = (data: TimeOffData, year: number) => {
    const entries = data.entries.filter(e => e.year === year);
    const rows = summarizeByMember(entries).flatMap(m =>
        m.entries.map(e => ({
            Member: e.member,
            Year: e.year,
            Type: e.type,
            'Start Date': e.startDate || '',
            'End Date': e.endDate || '',
            'Dates Known': e.startDate ? 'Yes' : 'No',
            Days: e.days,
            'Medical Report': e.type === SICK_TYPE ? (e.medicalReport ? 'Yes' : 'No') : '',
            'Report Reference': e.medicalReportRef,
            Note: e.note,
        })),
    );
    // BOM so Excel opens UTF-8 names correctly.
    const blob = new Blob(['\uFEFF' + Papa.unparse(rows)], { type: 'text/csv;charset=utf-8' });
    saveAs(blob, `time-off-${year}.csv`);
};
