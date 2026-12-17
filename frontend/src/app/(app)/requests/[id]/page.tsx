import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { can } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { Factor, Reason, RoomInfo, RoomRequest } from '@/lib/ops-types';
import { Notice, PageHeader, Panel, Tag, ui } from '@/components/ui';
import { Meter, StatusTag } from '@/components/ops/bits';
import { RequestActions } from '@/components/ops/request-actions';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Room request' };

type Detail = {
  request: RoomRequest;
  live: { score: number; factors: Factor[] } | null;
  scores: { stage: string; score: number; factors: Factor[]; ruleVersion: number; aiAssessment: { level: string; signals: string[]; source: 'ai' | 'rules'; rationale?: string } | null; computedAt: string }[];
  recommendations: { spaceId: string; rank: number; score: number; reasons: Reason[]; chosen: boolean; room: RoomInfo | null }[];
  events: { id: number; event: string; at: string; detail: Record<string, unknown> }[];
  reservation: { spaceId: string; startsAt: string; endsAt: string; status: string; affectedAt: string | null } | null;
  contenders: { id: string; requesterName: string; students: number; liveScore: number; status: string }[];
  rooms: { current: RoomInfo | null; requested: RoomInfo | null; suggested: RoomInfo | null; allocated: RoomInfo | null };
};

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const me = await requireRole('instructor', 'teaching_assistant', 'administrator', 'it_administrator');
  const { id } = await params;
  const sp = await searchParams;
  const { m, f, locale } = await getI18n();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let d: Detail;
  try {
    d = await serverFetch<Detail>('allocation', `/requests/${id}`);
  } catch (e) {
    if (e instanceof ServiceError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const r = d.request;
  const submitted = d.scores.find((x) => x.stage === 'submitted');
  const breakdown = d.live?.factors ?? d.scores.at(-1)?.factors ?? [];
  const urgency = submitted?.aiAssessment ?? null;
  const roomName = (x: RoomInfo | null) => (x ? `${x.buildingCode} ${pick(locale, x.name, x.nameAr)}` : '—');
  const reason = (x: Reason) => fill(m.req.detail.reasons[x.code as keyof typeof m.req.detail.reasons] ?? x.code, Object.fromEntries(Object.entries(x.params ?? {}).map(([k, v]) => [k, String(v)])));
  const open = ['pending', 'needs_attention', 'alternative_suggested'].includes(r.status);
  const reviewer = can(me.role, 'rooms.review');
  const mine = r.requesterId === me.id;
  const override = d.events.find((e) => e.event === 'approved' && e.detail.overrideReason);
  return (
    <>
      <Link href="/requests" className={s.muted}><ArrowLeft size={14} aria-hidden className="flip-rtl" /> {m.nav.requests}</Link>
      <PageHeader
        title={`${m.req.kinds[r.kind as keyof typeof m.req.kinds]} · ${r.requesterName}`}
        lead={`${m.req.purposes[r.purpose as keyof typeof m.req.purposes]} · ${f.dateTime(r.startsAt)} – ${f.time(r.endsAt)} · ${r.students} ${m.req.col.students.toLowerCase()}`}
        actions={<StatusTag value={r.status}>{m.req.status[r.status as keyof typeof m.req.status]}</StatusTag>}
      />
      <div className={s.stack}>
        {sp.created ? <Notice tone="ok" live>{m.shared.saved}</Notice> : null}
        {r.status === 'needs_attention' ? <Notice tone="warn">{m.req.detail.events.room_became_unavailable}</Notice> : null}
        {d.reservation?.affectedAt ? <Notice tone="warn">{m.dash.own.affected}</Notice> : null}
        {override ? <Notice tone="info">{fill(m.req.detail.overridden, { reason: String(override.detail.overrideReason) })}</Notice> : null}
        <div className={s.cols}>
          <div className={s.stack}>
            <Panel title={m.req.detail.priority} description={fill(m.req.detail.priorityLead, { version: submitted?.ruleVersion ?? 1 })}>
              <div className={s.spread} style={{ marginBlockEnd: '0.75rem' }}>
                <strong style={{ fontSize: 'var(--step-3)' }}>{f.number(d.live?.score ?? r.priorityScore)}</strong>
                {r.emergency ? <Tag tone="bad">{m.req.emergency}</Tag> : null}
              </div>
              {d.live ? <p className={s.muted}>{fill(m.req.detail.liveNote, { score: f.number(d.live.score) })}</p> : null}
              {breakdown.map((x) => (
                <div key={x.factor} style={{ marginBlock: '0.4rem' }}>
                  <div className={s.spread}><span>{m.req.detail.factor[x.factor as keyof typeof m.req.detail.factor]}</span><span className={s.muted}>{fill(m.req.detail.points, { points: f.number(x.points), max: f.number(x.max) })}</span></div>
                  <Meter value={x.max ? (x.points / x.max) * 100 : 0} label={x.factor} />
                </div>
              ))}
            </Panel>
            <Panel title={m.req.detail.recommendations} description={m.req.detail.recommendationsLead} flush>
              {d.recommendations.length === 0 ? <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.req.detail.noRecommendations}</p> : (
                <ol className={s.list}>
                  {d.recommendations.map((x) => (
                    <li key={x.spaceId}>
                      <div className={s.spread}>
                        <span className={s.itemTitle}>{x.rank}. {roomName(x.room)} {x.room ? <span className={s.muted}>· {fill(m.req.detail.seats, { n: x.room.capacity })}</span> : null}</span>
                        {x.chosen ? <Tag tone="ok">{m.req.status.approved}</Tag> : <span className={s.muted}>{f.number(x.score)}</span>}
                      </div>
                      <ul className={s.itemMeta} style={{ margin: '0.25rem 0 0', paddingInlineStart: '1.1rem' }}>
                        {x.reasons.map((y, i) => <li key={i}>{reason(y)}</li>)}
                      </ul>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel title={m.req.detail.timeline} flush>
              <ul className={s.list}>
                {d.events.map((e) => (
                  <li key={e.id} className={s.spread}>
                    <span>{m.req.detail.events[e.event as keyof typeof m.req.detail.events] ?? e.event}{e.detail.note ? <span className={s.muted}> · {String(e.detail.note)}</span> : null}</span>
                    <span className={s.muted}>{f.dateTime(e.at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <div className={s.stack}>
            <RequestActions
              request={{ id: r.id, status: r.status, requestedSpaceId: r.requestedSpaceId, suggestedSpaceId: r.suggestedSpaceId }}
              rooms={[...d.recommendations.map((x) => x.room), d.rooms.requested, d.rooms.suggested].filter((x, i, a): x is RoomInfo => !!x && a.findIndex((y) => y?.id === x.id) === i)}
              reviewer={reviewer && open}
              requester={mine}
              canCancel={(mine || reviewer) && (open || r.status === 'approved')}
              suggestedName={roomName(d.rooms.suggested)}
            />
            <Panel title={m.shared.room}>
              <dl className={s.stackSm} style={{ margin: 0 }}>
                {d.rooms.current ? <div className={s.spread}><dt>{m.req.detail.current}</dt><dd>{roomName(d.rooms.current)}</dd></div> : null}
                {d.rooms.requested ? <div className={s.spread}><dt>{m.req.detail.requested}</dt><dd>{roomName(d.rooms.requested)}</dd></div> : null}
                {d.rooms.suggested ? <div className={s.spread}><dt>{m.req.detail.suggested}</dt><dd>{roomName(d.rooms.suggested)}</dd></div> : null}
                {d.rooms.allocated ? <div className={s.spread}><dt>{m.req.detail.reservation}</dt><dd><strong>{roomName(d.rooms.allocated)}</strong></dd></div> : null}
              </dl>
              {r.requirements.length ? <div className={s.chips} style={{ marginBlockStart: '0.75rem' }}>{r.requirements.map((e) => <Tag key={e}>{m.shared.equipment[e as keyof typeof m.shared.equipment] ?? e}</Tag>)}</div> : null}
              <p style={{ marginBlockEnd: 0 }}><strong>{m.shared.reason}:</strong> {r.reason}</p>
              {r.notes ? <p className={s.muted}>{r.notes}</p> : null}
              {r.decisionNote ? <p><strong>{m.shared.note}:</strong> {r.decisionNote}</p> : null}
            </Panel>
            {urgency && (reviewer || can(me.role, 'rooms.read_all')) ? (
              <Panel title={m.req.detail.urgency} description={m.req.detail.urgencyLead}>
                <div className={s.spread}>
                  <StatusTag value={urgency.level}>{m.req.detail.urgencyLevel[urgency.level as keyof typeof m.req.detail.urgencyLevel]}</StatusTag>
                  <Tag>{m.req.detail.urgencySource[urgency.source]}</Tag>
                </div>
                {urgency.signals.length ? <p className={s.muted}>{m.req.detail.signals}: {urgency.signals.join(', ')}</p> : null}
                {urgency.rationale ? <p>{urgency.rationale}</p> : null}
              </Panel>
            ) : null}
            {d.contenders.length ? (
              <Panel title={m.req.detail.contenders} description={m.req.detail.contendersLead} flush>
                <ul className={s.list}>
                  {d.contenders.map((c) => (
                    <li key={c.id} className={s.spread}>
                      <Link href={`/requests/${c.id}`}>{c.requesterName} · {c.students}</Link>
                      <strong>{f.number(c.liveScore)}</strong>
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
