import type { Metadata } from 'next';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import type { ReportType } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { Empty, PageHeader, Panel, ui } from '@/components/ui';
import { GenerateReport } from '@/components/reports/generate';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Reports' };

type Item = { id: string; type: ReportType; periodFrom: string | null; periodTo: string | null; generatedAt: string };

export default async function ReportsPage() {
  await requireRole('administrator', 'facility_manager', 'it_administrator');
  const { m, f } = await getI18n();
  const data = await serverFetch<{ types: ReportType[]; recent: Item[] }>('report', '/');
  return (
    <>
      <PageHeader title={m.reports.title} lead={m.reports.lead} />
      <div className={s.cols}>
        <Panel title={m.reports.recent} flush>
          {data.recent.length === 0 ? (
            <Empty icon={<FileText size={28} aria-hidden />} title={m.reports.noReports} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.reports.type}</th>
                    <th>{m.common.date}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/reports/${r.id}`} className={ui.cellMain}>
                          {m.reports[`type_${r.type}`]}
                        </Link>
                        <div className={ui.cellSub}>
                          {r.periodFrom && r.periodTo ? fill(m.reports.period, { from: f.date(r.periodFrom), to: f.date(r.periodTo) }) : '—'}
                        </div>
                      </td>
                      <td>{f.dateTime(r.generatedAt)}</td>
                      <td style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                        <a href={`/api/reports/${r.id}/export?format=pdf`} download>{m.reports.exportPdf}</a>
                        {' · '}
                        <a href={`/api/reports/${r.id}/export?format=csv`} download>{m.reports.exportCsv}</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title={m.reports.generate}>
          <GenerateReport types={data.types} />
        </Panel>
      </div>
    </>
  );
}
