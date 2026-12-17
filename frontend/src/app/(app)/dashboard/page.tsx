import type { Metadata } from 'next';
import Link from 'next/link';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, tryServerFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { BellRing, Building2, CalendarClock, CheckCircle2, DoorClosed, Gauge, Inbox, ShieldX, Wrench } from 'lucide-react';
import { ButtonLink, Empty, Input, Notice, PageHeader, Panel, Select, Stat, Tag, ui } from '@/components/ui';
import { BarChart } from '@/components/charts/bar-chart';
import { Meter, StatusTag, hhmm } from '@/components/ops/bits';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Dashboard' };

type UtilRow = { roomId: string; name: string; nameAr: string | null; kind: string; buildingCode: string; capacity: number; status: string; scheduledHours: number; bookedHours: number; percent: number | null };
type Campus = {
  period: { from: string; to: string };
  unavailable: string[];
  openHours: { start: number; end: number; days: string[] };
  kpis: Record<string, number | null>;
  utilisation: { rows: UtilRow[]; availableHoursPerRoom: number };
  buildings: { id: string; code: string; name: string; nameAr: string | null; rooms: number; avgPercent: number | null; unavailable: number }[];
  peak: { weekday: string; hour: number; rooms: number }[];
  requests: { byStatus: { key: string; n: number }[]; weekly: { week: string; n: number }[]; urgent: { id: string; requesterName: string; priorityScore: number; students: number; startsAt: string; purpose: string; status: string }[] };
  labs: { spaceId: string; spaceName: string; buildingName: string; granted: number; denied: number }[];
  insights: { code: string; severity: 'info' | 'warning' | 'critical'; params: Record<string, string | number> }[];
  options: { buildings: { id: string; code: string; name: string; nameAr: string | null }[]; departments: { id: string; code: string; name: string; nameAr: string | null }[]; instructors: { id: string; fullName: string }[]; labs: { id: string; name: string; buildingCode: string }[] };
};
type Own = {
  sessions: { id: string; weekday: string; startMin: number; endMin: number; room: { name: string; buildingCode: string; status: string } | null }[];
  reservations: { id: string; requestId: string; startsAt: string; endsAt: string; affectedAt: string | null; room: { name: string; buildingCode: string } | null }[];
  counts: { open: number; approved: number; rejected: number; total: number };
};
type MyLabs = { items: { lab: { id: string; name: string; buildingCode: string }; eligible: boolean; reason: string }[] };

const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole('administrator', 'it_administrator', 'instructor', 'teaching_assistant');
  const { m, f, locale } = await getI18n();
  const sp = await searchParams;

  if (me.role === 'instructor' || me.role === 'teaching_assistant') {
    const [own, labs] = await Promise.all([serverFetch<Own>('allocation', '/me/overview'), tryServerFetch<MyLabs>('access', '/me/labs')]);
    const order = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
    return (
      <>
        <PageHeader title={m.dash.title} lead={m.dash.leadOwn} actions={<ButtonLink href="/requests/new" variant="primary">{m.dash.own.newRequest}</ButtonLink>} />
        <div className={s.stack}>
          <div className={`${s.kpis} ${s.kpis4}`}>
            <Stat icon={<Inbox size={16} />} label={m.dash.own.open} value={own.counts.open} href="/requests" />
            <Stat icon={<CheckCircle2 size={16} />} tone="ok" label={m.dash.own.approved} value={own.counts.approved} href="/requests" />
            <Stat icon={<DoorClosed size={16} />} label={m.dash.own.rejected} value={own.counts.rejected} href="/requests" />
            <Stat icon={<Building2 size={16} />} label={m.dash.own.labs} value={labs ? labs.items.filter((l) => l.eligible).length : '—'} href="/access" />
          </div>
          <div className={s.colsEven}>
            <Panel title={m.dash.own.sessions} flush>
              {own.sessions.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.dash.own.noSessions}</p> : (
                <ul className={s.list}>
                  {[...own.sessions].sort((a, b) => order.indexOf(a.weekday) - order.indexOf(b.weekday) || a.startMin - b.startMin).map((x) => (
                    <li key={x.id} className={s.spread}>
                      <span>{m.days[x.weekday as keyof typeof m.days]} {hhmm(x.startMin)}–{hhmm(x.endMin)}</span>
                      <span>{x.room ? `${x.room.buildingCode} ${x.room.name}` : '—'} {x.room && x.room.status !== 'available' ? <StatusTag value={x.room.status}>{m.shared.roomStatus[x.room.status as 'available']}</StatusTag> : null}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title={m.dash.own.bookings} flush>
              {own.reservations.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.dash.own.noBookings}</p> : (
                <ul className={s.list}>
                  {own.reservations.map((r) => (
                    <li key={r.id}>
                      <Link href={`/requests/${r.requestId}`} className={s.itemTitle}>{r.room ? `${r.room.buildingCode} ${r.room.name}` : '—'}</Link>
                      <div className={s.itemMeta}>{f.dateTime(r.startsAt)} – {f.time(r.endsAt)}</div>
                      {r.affectedAt ? <Notice tone="warn">{m.dash.own.affected}</Notice> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <Panel title={m.nav.labs} flush actions={<ButtonLink href="/access" size="small">{m.nav.labs}</ButtonLink>}>
            {!labs || labs.items.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.dash.own.noLabs}</p> : (
              <ul className={s.list}>
                {labs.items.map((l) => (
                  <li key={l.lab.id} className={s.spread}>
                    <span>{l.lab.buildingCode} {l.lab.name}</span>
                    <Tag tone={l.eligible ? 'ok' : 'neutral'}>{m.access.reasons[l.reason as keyof typeof m.access.reasons] ?? l.reason}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </>
    );
  }

  const q = new URLSearchParams();
  if (isDate(sp.from)) q.set('from', sp.from!);
  if (isDate(sp.to)) q.set('to', sp.to!);
  for (const k of ['buildingId', 'departmentId', 'instructorId', 'labId']) if (isId(sp[k])) q.set(k, sp[k]!);
  if (sp.roomType === 'classroom' || sp.roomType === 'laboratory') q.set('roomType', sp.roomType);
  const d = await serverFetch<Campus>('report', `/insights/campus?${q}`);
  const k = d.kpis;
  const val = (v: number | null | undefined, fmt: (n: number) => string = (n) => f.number(n)) => (v === null || v === undefined ? '—' : fmt(v));
  // With ten rooms or fewer, one ranked list says it all; with more, the five at each end.
  const rated = d.utilisation.rows.filter((r) => r.percent !== null);
  const split = rated.length > 10;
  const top = rated.slice(0, 5);
  const bottom = rated.slice(-5).reverse();
  const hours = [...new Set(d.peak.map((p) => p.hour))].sort((a, b) => a - b);
  const maxPeak = Math.max(1, ...d.peak.map((p) => p.rooms));
  const roomLabel = (r: UtilRow) => `${r.buildingCode} ${pick(locale, r.name, r.nameAr)}`;
  const RankList = ({ rows }: { rows: UtilRow[] }) => (
    <ol className={s.rank}>
      {rows.map((r) => (
        <li key={r.roomId}>
          <div className={s.rankHead}>
            <span className={s.rankName}>{roomLabel(r)} {r.status !== 'available' ? <StatusTag value={r.status}>{m.shared.roomStatus[r.status as 'available']}</StatusTag> : null}</span>
            <span className={s.muted}>{fill(m.shared.hours, { n: f.number(r.scheduledHours + r.bookedHours) })}</span>
          </div>
          <Meter value={r.percent} label={roomLabel(r)} />
        </li>
      ))}
    </ol>
  );
  const noRequests = d.requests.weekly.every((w) => w.n === 0);
  return (
    <>
      <PageHeader title={m.dash.title} lead={m.dash.leadCampus} actions={<ButtonLink href="/requests" variant="primary">{m.nav.requests}</ButtonLink>} />
      <div className={s.stack}>
        <form className={s.filters} method="get" role="search" aria-label={m.dash.filters}>
          <div><label className={ui.label} htmlFor="d-from">{m.dash.from}</label><Input id="d-from" name="from" type="date" defaultValue={d.period.from} /></div>
          <div><label className={ui.label} htmlFor="d-to">{m.dash.to}</label><Input id="d-to" name="to" type="date" defaultValue={d.period.to} /></div>
          <div>
            <label className={ui.label} htmlFor="d-b">{m.dash.building}</label>
            <Select id="d-b" name="buildingId" defaultValue={sp.buildingId ?? ''}>
              <option value="">{m.shared.any}</option>
              {d.options.buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {pick(locale, b.name, b.nameAr)}</option>)}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="d-dep">{m.dash.department}</label>
            <Select id="d-dep" name="departmentId" defaultValue={sp.departmentId ?? ''}>
              <option value="">{m.shared.any}</option>
              {d.options.departments.map((x) => <option key={x.id} value={x.id}>{x.code} · {pick(locale, x.name, x.nameAr)}</option>)}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="d-t">{m.dash.roomType}</label>
            <Select id="d-t" name="roomType" defaultValue={sp.roomType ?? ''}>
              <option value="">{m.shared.any}</option>
              <option value="classroom">{m.shared.roomTypes.classroom}</option>
              <option value="laboratory">{m.shared.roomTypes.laboratory}</option>
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="d-i">{m.dash.instructor}</label>
            <Select id="d-i" name="instructorId" defaultValue={sp.instructorId ?? ''}>
              <option value="">{m.shared.any}</option>
              {d.options.instructors.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="d-l">{m.dash.lab}</label>
            <Select id="d-l" name="labId" defaultValue={sp.labId ?? ''}>
              <option value="">{m.shared.any}</option>
              {d.options.labs.map((x) => <option key={x.id} value={x.id}>{x.buildingCode} {x.name}</option>)}
            </Select>
          </div>
          <div className={s.filterActions}>
            <button type="submit" className={`${ui.btn} ${ui.primary}`}>{m.shared.apply}</button>
            <Link href="/dashboard" className={`${ui.btn} ${ui.ghost}`}>{m.shared.reset}</Link>
          </div>
        </form>
        {d.unavailable.length ? <Notice tone="warn">{fill(m.shared.sourceDown, { sources: d.unavailable.join(', ') })}</Notice> : null}
        <div className={`${s.kpis} ${s.kpis4}`}>
          <Stat icon={<Building2 size={16} />} label={m.dash.kpi.rooms} value={val(k.rooms)} note={`${val(k.available)} ${m.dash.kpi.available.toLowerCase()}`} />
          <Stat icon={<Wrench size={16} />} tone={(k.unavailable ?? 0) + (k.maintenance ?? 0) > 0 ? 'warn' : undefined} label={m.dash.kpi.outOfService} value={val((k.unavailable ?? 0) + (k.maintenance ?? 0))} note={`${val(k.openMaintenance)} ${m.dash.kpi.openMaintenance.toLowerCase()}`} href="/maintenance" />
          <Stat icon={<Gauge size={16} />} label={m.dash.kpi.utilisation} value={val(k.averageUtilisation, (n) => `${f.number(n)}%`)} />
          <Stat icon={<Inbox size={16} />} tone={(k.urgentRequests ?? 0) > 0 ? 'warn' : undefined} label={m.dash.kpi.openRequests} value={val(k.openRequests)} note={`${val(k.urgentRequests)} ${m.dash.kpi.urgent.toLowerCase()}`} href="/requests" />
          <Stat icon={<CalendarClock size={16} />} tone="ok" label={m.dash.kpi.approvalRate} value={val(k.approvalRate, (n) => `${f.number(n)}%`)} note={k.avgDecisionHours === null ? undefined : `${m.dash.kpi.decisionHours}: ${fill(m.shared.hours, { n: f.number(k.avgDecisionHours!) })}`} />
          <Stat icon={<ShieldX size={16} />} tone={(k.accessDenied ?? 0) > 0 ? 'warn' : undefined} label={m.dash.kpi.accessDenied} value={val(k.accessDenied)} note={`${val(k.accessGranted)} ${m.dash.kpi.accessGranted.toLowerCase()}`} href="/access/log" />
          <Stat icon={<BellRing size={16} />} tone={(k.criticalAlerts ?? 0) > 0 ? 'bad' : (k.openAlerts ?? 0) > 0 ? 'warn' : undefined} label={m.dash.kpi.openAlerts} value={val(k.openAlerts)} note={`${val(k.criticalAlerts)} ${m.dash.kpi.critical.toLowerCase()}`} href="/alerts" />
        </div>
        <Panel title={m.dash.insights} description={m.dash.insightsLead}>
          {d.insights.length === 0 ? <p className={s.muted}>{m.dash.noInsights}</p> : (
            <ul className={s.stackSm} style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {d.insights.map((i, n) => (
                <li key={n}><Notice tone={i.severity === 'critical' ? 'bad' : i.severity === 'warning' ? 'warn' : 'info'}>{fill(m.dash.insight[i.code as keyof typeof m.dash.insight] ?? i.code, Object.fromEntries(Object.entries(i.params).map(([a, b]) => [a, typeof b === 'number' ? f.number(b) : b])))}</Notice></li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={m.dash.utilisation} description={fill(m.dash.utilisationLead, { start: hhmm(d.openHours.start), end: hhmm(d.openHours.end), days: d.openHours.days.length })}>
          {rated.length === 0 ? <Empty title={m.common.notAvailable} /> : split ? (
            <div className={s.colsEven}>
              <div>
                <h3 className={s.sectionTitle}>{m.dash.mostUsed}</h3>
                <RankList rows={top} />
              </div>
              <div>
                <h3 className={s.sectionTitle}>{m.dash.leastUsed}</h3>
                <RankList rows={bottom} />
              </div>
            </div>
          ) : (
            <>
              <h3 className={s.sectionTitle}>{m.dash.allRooms}</h3>
              <div className={s.colsEven}>
                <RankList rows={rated.slice(0, Math.ceil(rated.length / 2))} />
                <RankList rows={rated.slice(Math.ceil(rated.length / 2))} />
              </div>
            </>
          )}
        </Panel>
        <div className={s.colsEven}>
          <Panel title={m.dash.buildings} flush>
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead><tr><th>{m.shared.building}</th><th>{m.dash.rooms}</th><th>{m.dash.utilisationShort}</th><th>{m.dash.kpi.outOfService}</th></tr></thead>
                <tbody>
                  {d.buildings.map((b) => (
                    <tr key={b.id}>
                      <td><Link href={`/dashboard?buildingId=${b.id}`} className={ui.cellMain}>{b.code}</Link><span className={ui.cellSub}>{pick(locale, b.name, b.nameAr)}</span></td>
                      <td>{b.rooms}</td>
                      <td style={{ minWidth: 140 }}><Meter value={b.avgPercent} label={b.code} /></td>
                      <td>{b.unavailable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title={m.dash.requestsWeekly}>
            {noRequests ? <Empty icon={<Inbox size={20} />} title={m.dash.noRequestsPeriod} /> : (
              <BarChart data={d.requests.weekly.map((w) => ({ label: f.dateShort(`${w.week}T12:00:00Z`), v: w.n }))} ariaLabel={m.dash.requestsWeekly} valueLabel={m.nav.requests} height={180} />
            )}
            <div className={s.chips} style={{ marginBlockStart: '0.75rem' }}>
              {d.requests.byStatus.map((x) => <StatusTag key={x.key} value={x.key}>{m.req.status[x.key as keyof typeof m.req.status] ?? x.key}: {x.n}</StatusTag>)}
            </div>
          </Panel>
        </div>
        <Panel title={m.dash.peak} description={m.dash.peakLead} flush>
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table} style={{ fontVariantNumeric: 'tabular-nums' }}>
              <thead><tr><th />{hours.map((h) => <th key={h} style={{ textAlign: 'center' }}>{String(h).padStart(2, '0')}</th>)}</tr></thead>
              <tbody>
                {d.openHours.days.map((day) => (
                  <tr key={day}>
                    <th scope="row">{m.daysShort[day as keyof typeof m.daysShort]}</th>
                    {hours.map((h) => {
                      const v = d.peak.find((p) => p.weekday === day && p.hour === h)?.rooms ?? 0;
                      return <td key={h} style={{ textAlign: 'center', background: v ? `color-mix(in srgb, var(--series-1) ${Math.round((v / maxPeak) * 70)}%, transparent)` : undefined }}>{v ? f.number(v) : ''}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <div className={s.colsEven}>
          <Panel title={m.dash.urgentQueue} flush actions={<ButtonLink href="/requests" size="small">{m.nav.requests}</ButtonLink>}>
            {d.requests.urgent.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.req.empty}</p> : (
              <ul className={s.list}>
                {d.requests.urgent.map((r) => (
                  <li key={r.id} className={s.spread}>
                    <span><Link href={`/requests/${r.id}`} className={s.itemTitle}>{r.requesterName}</Link><span className={s.itemMeta}>{m.req.purposes[r.purpose as keyof typeof m.req.purposes]} · {f.dateTime(r.startsAt)} · {fill(m.dash.students, { n: f.number(r.students) })}</span></span>
                    <Tag tone="bad">{f.number(r.priorityScore)}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={m.dash.labs} description={m.dash.labsLead} flush>
            {d.labs.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.access.log.empty}</p> : (
              <div className={ui.tableWrap} tabIndex={0}>
                <table className={ui.table}>
                  <thead><tr><th>{m.shared.lab}</th><th>{m.dash.granted}</th><th>{m.dash.denied}</th></tr></thead>
                  <tbody>
                    {d.labs.map((l) => (
                      <tr key={l.spaceId}><td>{l.spaceName}<span className={ui.cellSub}>{l.buildingName}</span></td><td>{l.granted}</td><td>{l.denied ? <Tag tone="bad">{l.denied}</Tag> : 0}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
