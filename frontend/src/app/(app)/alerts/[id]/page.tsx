import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { can } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { PageHeader, Panel, Tag, ui } from '@/components/ui';
import { StatusTag } from '@/components/ops/bits';
import { AlertWorkflow } from '@/components/ops/alert-workflow';
import type { Alert } from '../page';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Alert' };

export default async function AlertPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('administrator', 'it_administrator');
  const { id } = await params;
  const { m, f } = await getI18n();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let d: { alert: Alert; notes: { id: number; authorName: string; body: string; statusChange: string | null; createdAt: string }[]; related: { id: number; at: string; decision: string; reason: string; spaceName: string; userName: string; source: string }[] };
  try {
    d = await serverFetch('access', `/alerts/${id}`);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    throw e;
  }
  const a = d.alert;
  return (
    <>
      <Link href="/alerts" className={s.muted}><ArrowLeft size={14} aria-hidden className="flip-rtl" /> {m.nav.alerts}</Link>
      <PageHeader
        title={m.alerts.kinds[a.kind as keyof typeof m.alerts.kinds] ?? a.kind}
        lead={a.title}
        actions={<><StatusTag value={a.severity}>{m.shared.severities[a.severity as keyof typeof m.shared.severities]}</StatusTag> <StatusTag value={a.status}>{m.alerts.status[a.status as keyof typeof m.alerts.status]}</StatusTag></>}
      />
      <div className={s.cols}>
        <div className={s.stack}>
          <Panel title={m.alerts.detail}>
            <dl className={s.stackSm} style={{ margin: 0 }}>
              {a.userName ? <div className={s.spread}><dt>{m.shared.person}</dt><dd>{a.userName}</dd></div> : null}
              {a.spaceName ? <div className={s.spread}><dt>{m.shared.lab}</dt><dd>{a.spaceName}{a.buildingName ? ` · ${a.buildingName}` : ''}</dd></div> : null}
              {a.reason ? <div className={s.spread}><dt>{m.shared.reason}</dt><dd>{m.access.reasons[a.reason as keyof typeof m.access.reasons] ?? a.reason}</dd></div> : null}
              {a.source ? <div className={s.spread}><dt>{m.alerts.source}</dt><dd>{a.source === 'simulated' ? m.shared.simulated : a.source === 'verified_hardware' ? m.shared.verified : a.source}</dd></div> : null}
              <div className={s.spread}><dt>{m.shared.when}</dt><dd>{f.dateTime(a.createdAt)} – {f.dateTime(a.lastSeenAt)}</dd></div>
            </dl>
            {Object.keys(a.detail ?? {}).length ? <pre className={s.muted} style={{ whiteSpace: 'pre-wrap', fontSize: 'var(--step--1)' }} dir="ltr">{JSON.stringify(a.detail, null, 2)}</pre> : null}
          </Panel>
          <Panel title={m.alerts.related} flush>
            {d.related.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.access.log.empty}</p> : (
              <div className={ui.tableWrap} tabIndex={0}>
                <table className={ui.table}>
                  <tbody>
                    {d.related.map((r) => (
                      <tr key={r.id}>
                        <td>{f.dateTime(r.at)}</td><td>{r.userName}</td><td>{r.spaceName}</td>
                        <td><StatusTag value={r.decision}>{r.decision === 'granted' ? m.access.log.granted : m.access.log.denied}</StatusTag></td>
                        <td><Tag>{r.source === 'simulated' ? m.shared.simulated : m.shared.verified}</Tag></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <div className={s.stack}>
          {can(me.role, 'alerts.manage') ? <AlertWorkflow id={a.id} status={a.status} /> : <p className={s.muted}>{m.alerts.readOnly}</p>}
          <Panel title={m.alerts.notes} flush>
            {d.notes.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.alerts.noNotes}</p> : (
              <ul className={s.list}>
                {d.notes.map((n) => (
                  <li key={n.id}>
                    <div className={s.spread}><strong>{n.authorName}</strong><span className={s.muted}>{f.dateTime(n.createdAt)}</span></div>
                    {n.statusChange ? <StatusTag value={n.statusChange}>{m.alerts.status[n.statusChange as keyof typeof m.alerts.status]}</StatusTag> : null}
                    {n.body ? <p style={{ margin: '0.25rem 0 0' }}>{n.body}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
