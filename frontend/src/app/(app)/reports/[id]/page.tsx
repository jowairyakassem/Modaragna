import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Download } from 'lucide-react';
import type { ReportType } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { Notice, PageHeader, Panel, ui } from '@/components/ui';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Report' };

type Doc = { title: string; subtitle: string; notes: string[]; tables: { title: string; columns: { key: string; label: string; align?: 'left' | 'right' }[]; rows: Record<string, unknown>[] }[] };
type Report = { id: string; type: ReportType; data: Record<string, unknown>; periodFrom: string | null; periodTo: string | null; generatedAt: string };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('administrator', 'facility_manager', 'it_administrator');
  const { id } = await params;
  const { m, f, locale } = await getI18n();
  let data: { report: Report; doc: Doc };
  try {
    data = await serverFetch('report', `/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 403) {
      return <Notice tone="bad">{m.reports.noAccess}</Notice>;
    }
    if (e instanceof ServiceError && [400, 404].includes(e.status)) notFound();
    throw e;
  }
  const { report: r, doc } = data;
  const notes = (() => {
    if (locale !== 'ar' || r.type === 'privacy') return doc.notes;
    if (r.type === 'prediction_accuracy') {
      const v = r.data.overallAreaErrorPercent;
      return [fill(m.reports.note_prediction_accuracy, { value: typeof v === 'number' ? f.number(v) : '—' })];
    }
    return [m.reports[`note_${r.type}`]];
  })();
  const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'number' ? f.number(v) : typeof v === 'boolean' ? (v ? m.common.yes : m.common.no) : String(v));
  return (
    <>
      <Link href="/reports" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem', fontSize: 'var(--step--1)' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.reports.back}
      </Link>
      <PageHeader
        title={m.reports[`type_${r.type}`]}
        lead={`${r.periodFrom && r.periodTo ? fill(m.reports.period, { from: f.date(r.periodFrom), to: f.date(r.periodTo) }) : ''} · ${fill(m.reports.generated, { time: f.dateTime(r.generatedAt) })}`}
        actions={
          <>
            <a className={`${ui.btn} ${ui.secondary}`} href={`/api/reports/${r.id}/export?format=csv`} download>
              <Download size={16} aria-hidden />
              {m.reports.exportCsv}
            </a>
            <a className={`${ui.btn} ${ui.primary}`} href={`/api/reports/${r.id}/export?format=pdf`} download>
              <Download size={16} aria-hidden />
              {m.reports.exportPdf}
            </a>
          </>
        }
      />
      <div className={s.stack}>
        {notes.length ? (
          <Notice tone="info">
            {notes.join(' ')}
            {locale === 'ar' ? ` ${m.reports.langNote}` : ''}
          </Notice>
        ) : null}
        {doc.tables.map((t) => (
          <Panel key={t.title} title={locale === 'ar' ? (m.reports.tableTitle[t.title] ?? t.title) : t.title} flush>
            {t.rows.length === 0 ? (
              <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.reports.noRows}</p>
            ) : (
              <div className={ui.tableWrap} tabIndex={0}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      {t.columns.map((c) => (
                        <th key={c.key} className={c.align === 'right' ? ui.num : undefined}>
                          {locale === 'ar' ? (m.reports.col[c.key] ?? c.label) : c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {t.rows.map((row, i) => (
                      <tr key={i}>
                        {t.columns.map((c) => (
                          <td key={c.key} className={c.align === 'right' ? ui.num : undefined}>
                            {locale === 'ar' && c.key === 'name' && typeof row.nameAr === 'string'
                              ? row.nameAr
                              : locale === 'ar' && c.key === 'area' && typeof row.areaAr === 'string'
                                ? row.areaAr
                                : cell(row[c.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}
