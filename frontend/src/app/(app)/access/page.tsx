import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { Empty, PageHeader, Panel, Tag, ui } from '@/components/ui';
import { StatusTag, hhmm } from '@/components/ops/bits';
import { DoorTry, AccessRequestButton } from '@/components/ops/access-self';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Laboratory access' };

type MyLabs = {
  items: { lab: { id: string; name: string; buildingCode: string; buildingName: string; status: string }; eligible: boolean; reason: string; policy: { restricted: boolean; days: string[]; openMin: number; closeMin: number } | null }[];
  grants: { id: string; spaceId: string; kind: string; startsAt: string; endsAt: string | null; reason: string }[];
  requests: { id: string; spaceId: string; status: string; startsAt: string; endsAt: string; createdAt: string; decisionNote: string | null; outsideDepartment: boolean }[];
};

export default async function AccessPage() {
  await requireRole('instructor', 'teaching_assistant');
  const { m, f } = await getI18n();
  const d = await serverFetch<MyLabs>('access', '/me/labs');
  const labName = new Map(d.items.map((i) => [i.lab.id, `${i.lab.buildingCode} ${i.lab.name}`]));
  return (
    <>
      <PageHeader title={m.access.title} lead={m.access.lead} />
      <div className={s.stack}>
        <Panel flush>
          {d.items.length === 0 ? <Empty title={m.dash.own.noLabs} /> : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead><tr><th>{m.shared.lab}</th><th>{m.shared.status}</th><th>{m.access.manage.days}</th><th /></tr></thead>
                <tbody>
                  {d.items.map((i) => (
                    <tr key={i.lab.id}>
                      <td><span className={ui.cellMain}>{i.lab.name}</span><span className={ui.cellSub}>{i.lab.buildingName}</span></td>
                      <td>
                        <Tag tone={i.eligible ? 'ok' : 'neutral'}>{i.eligible ? m.access.eligible : m.access.notEligible}</Tag>
                        <span className={ui.cellSub}>{m.access.reasons[i.reason as keyof typeof m.access.reasons] ?? i.reason}</span>
                      </td>
                      <td>{i.policy ? fill(m.access.hours, { days: i.policy.days.map((x) => m.daysShort[x as keyof typeof m.daysShort]).join(' '), open: hhmm(i.policy.openMin), close: hhmm(i.policy.closeMin) }) : '—'}</td>
                      <td>
                        <div className={s.row}>
                          <DoorTry spaceId={i.lab.id} />
                          {!i.eligible ? <AccessRequestButton spaceId={i.lab.id} labName={`${i.lab.buildingCode} ${i.lab.name}`} /> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <div className={s.colsEven}>
          <Panel title={m.access.myGrants} flush>
            {d.grants.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.access.manage.noGrants}</p> : (
              <ul className={s.list}>
                {d.grants.map((g) => (
                  <li key={g.id} className={s.spread}>
                    <span>{labName.get(g.spaceId) ?? g.spaceId}</span>
                    <span className={s.muted}>{g.kind === 'temporary' ? m.access.temporary : m.access.permanent} · {g.endsAt ? fill(m.access.until, { date: f.dateTime(g.endsAt) }) : m.access.noEnd}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={m.access.myRequests} flush>
            {d.requests.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.access.manage.noRequests}</p> : (
              <ul className={s.list}>
                {d.requests.map((r) => (
                  <li key={r.id}>
                    <div className={s.spread}><span>{labName.get(r.spaceId) ?? r.spaceId}</span><StatusTag value={r.status === 'pending' ? 'pending' : r.status}>{m.access.reqStatus[r.status as keyof typeof m.access.reqStatus]}</StatusTag></div>
                    <div className={s.itemMeta}>{f.dateTime(r.startsAt)} – {f.dateTime(r.endsAt)}{r.decisionNote ? ` · ${r.decisionNote}` : ''}</div>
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
