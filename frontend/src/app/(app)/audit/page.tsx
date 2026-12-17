import type { Metadata } from 'next';
import { CircleCheck, CircleX, ShieldX } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { Button, ButtonLink, Empty, Input, PageHeader, Panel, Select, Stat, Tag, ui } from '@/components/ui';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Audit log' };

type Row = { id: string; occurredAt: string; userEmail: string | null; fullName: string | null; action: string; result: 'success' | 'failure' | 'denied'; detail: Record<string, unknown> | null; ip: string | null };
type Summary = { denied24h: number; failedSignIns24h: number; signIns24h: number; oldest: string | null };

const PAGE_SIZE = 50;
const RESULTS = ['success', 'failure', 'denied'] as const;
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Short, readable detail; values only, never secrets (the services do not log them). */
function describe(d: Row['detail']): string {
  if (!d) return '';
  return Object.entries(d)
    .filter(([k]) => !/token|password|hash/i.test(k))
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ')
    .slice(0, 160);
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ user?: string; action?: string; result?: string; from?: string; to?: string; page?: string }> }) {
  await requireRole('administrator', 'it_administrator');
  const sp = await searchParams;
  const { m, f } = await getI18n();
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = new URLSearchParams();
  if (sp.user) filters.set('user', sp.user.slice(0, 120));
  if (sp.action) filters.set('action', sp.action.slice(0, 60));
  if (RESULTS.includes(sp.result as never)) filters.set('result', sp.result!);
  if (isDate(sp.from)) filters.set('from', sp.from!);
  if (isDate(sp.to)) filters.set('to', sp.to!);
  const q = new URLSearchParams(filters);
  q.set('page', String(page));
  q.set('pageSize', String(PAGE_SIZE));
  const [data, summary] = await Promise.all([
    serverFetch<{ items: Row[]; total: number; actions: string[] }>('user', `/audit?${q}`),
    serverFetch<Summary>('user', '/audit/summary'),
  ]);
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const link = (p: number) => {
    const u = new URLSearchParams(filters);
    if (p > 1) u.set('page', String(p));
    return `/audit?${u}`;
  };
  const label = (a: string) => m.audit.actions[a] ?? a;
  const RESULT_ICON = { success: CircleCheck, failure: CircleX, denied: ShieldX } as const;
  const RESULT_TONE = { success: 'ok', failure: 'warn', denied: 'bad' } as const;
  return (
    <>
      <PageHeader title={m.audit.title} lead={m.audit.lead} />
      <div className={s.stack}>
        <div className={s.kpis}>
          <Stat label={m.audit.signIns} value={f.number(summary.signIns24h)} />
          <Stat label={m.audit.failedSignIns} value={f.number(summary.failedSignIns24h)} />
          <Stat label={m.audit.denied} value={f.number(summary.denied24h)} />
          <Stat label={m.audit.oldest} value={summary.oldest ? f.date(summary.oldest) : '—'} />
        </div>
        <form className={s.toolbar} method="get" role="search" style={{ marginBlockEnd: 0 }}>
          <div style={{ flex: '2 1 220px' }}>
            <label className={ui.label} htmlFor="a-user">{m.audit.user}</label>
            <Input id="a-user" name="user" type="search" defaultValue={sp.user ?? ''} dir="ltr" />
          </div>
          <div>
            <label className={ui.label} htmlFor="a-action">{m.audit.action}</label>
            <Select id="a-action" name="action" defaultValue={sp.action ?? ''}>
              <option value="">{m.audit.anyAction}</option>
              {data.actions.map((a) => (
                <option key={a} value={a}>{label(a)}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="a-result">{m.audit.result}</label>
            <Select id="a-result" name="result" defaultValue={sp.result ?? ''}>
              <option value="">{m.audit.anyResult}</option>
              {RESULTS.map((r) => (
                <option key={r} value={r}>{m.audit[`result_${r}`]}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="a-from">{m.audit.from}</label>
            <Input id="a-from" name="from" type="date" defaultValue={isDate(sp.from) ? sp.from : ''} />
          </div>
          <div>
            <label className={ui.label} htmlFor="a-to">{m.audit.to}</label>
            <Input id="a-to" name="to" type="date" defaultValue={isDate(sp.to) ? sp.to : ''} />
          </div>
          <div className={s.row} style={{ minWidth: 0 }}>
            <Button type="submit">{m.audit.filter}</Button>
            {filters.toString() ? <ButtonLink href="/audit" variant="ghost">{m.audit.clear}</ButtonLink> : null}
          </div>
        </form>
        <Panel title={fill(m.audit.count, { shown: f.number(data.items.length), total: f.number(data.total) })} flush>
          {data.items.length === 0 ? (
            <Empty title={m.audit.empty} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.audit.time}</th>
                    <th>{m.audit.who}</th>
                    <th>{m.audit.what}</th>
                    <th>{m.audit.result}</th>
                    <th>{m.audit.detail}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => {
                    const Icon = RESULT_ICON[r.result];
                    return (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{f.dateTime(r.occurredAt)}</td>
                        <td>
                          <span className={ui.cellMain}>{r.fullName ?? r.userEmail ?? m.audit.system}</span>
                          {r.fullName && r.userEmail ? <span className={ui.cellSub} dir="ltr">{r.userEmail}</span> : null}
                        </td>
                        <td>{label(r.action)}</td>
                        <td>
                          <Tag tone={RESULT_TONE[r.result]} icon={<Icon size={12} aria-hidden />}>{m.audit[`result_${r.result}`]}</Tag>
                        </td>
                        <td>
                          <span className={ui.cellSub} dir="ltr" style={{ wordBreak: 'break-word' }}>{describe(r.detail)}</span>
                          {r.ip ? <span className={ui.cellSub} dir="ltr">{r.ip}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        {pages > 1 ? (
          <nav className={s.spread} aria-label={fill(m.common.pageOf, { page, pages })}>
            <span className={s.muted}>{fill(m.common.pageOf, { page, pages })}</span>
            <div className={s.row}>
              {page > 1 ? <ButtonLink href={link(page - 1)} size="small">{m.common.previous}</ButtonLink> : null}
              {page < pages ? <ButtonLink href={link(page + 1)} size="small">{m.common.next}</ButtonLink> : null}
            </div>
          </nav>
        ) : null}
      </div>
    </>
  );
}
