'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n/client';
import { campusNow, TEACHING_WEEK, toMinutes, WEEK } from '@/lib/clock';
import { pick } from '@/lib/pick';
import type { TimetableSession, Weekday } from '@/lib/types';
import s from './timetable.module.css';

type Placed = TimetableSession & { lane: number; lanes: number };

/** Lays out overlapping classes side by side in lanes, per day. */
function layout(items: TimetableSession[]): Placed[] {
  const sorted = [...items].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    cluster.forEach((c) => (c.lanes = lanes));
    out.push(...cluster);
    cluster = [];
  };
  for (const it of sorted) {
    const start = toMinutes(it.startTime);
    if (start >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((c) => toMinutes(c.endTime) > start).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ ...it, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, toMinutes(it.endTime));
  }
  if (cluster.length) flush();
  return out;
}

export function WeekGrid({ sessions, onSelect }: { sessions: TimetableSession[]; onSelect?: (s: TimetableSession) => void }) {
  const { m, locale } = useI18n();
  const [now, setNow] = useState<{ weekday: Weekday; minutes: number } | null>(null);
  useEffect(() => {
    setNow(campusNow());
    const id = setInterval(() => setNow(campusNow()), 60_000);
    return () => clearInterval(id);
  }, []);

  const days = sessions.some((x) => x.weekday === 'fri') ? WEEK : TEACHING_WEEK;
  const starts = sessions.map((x) => toMinutes(x.startTime));
  const ends = sessions.map((x) => toMinutes(x.endTime));
  const first = Math.min(8 * 60, ...starts);
  const last = Math.max(18 * 60, ...ends);
  const from = Math.floor(first / 60) * 60;
  const to = Math.ceil(last / 60) * 60;
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from / 60 + i);
  const hourPx = 56;
  const y = (min: number) => ((min - from) / 60) * hourPx;

  const blockBody = (x: TimetableSession) => (
    <>
      <strong>{x.course.code}</strong>
      <span>{pick(locale, x.course.title, x.course.titleAr)}</span>
      <span>
        {x.startTime}–{x.endTime} · {x.room.building} {pick(locale, x.room.name, x.room.nameAr)}
      </span>
    </>
  );

  return (
    <>
      <div className={s.desktop}>
        <div className={s.grid} style={{ ['--days' as string]: days.length }}>
          <div className={s.corner} />
          {days.map((d) => (
            <div key={d} className={s.head} data-today={now?.weekday === d}>
              {m.days[d]}
            </div>
          ))}
          <div className={s.hours}>
            {hours.map((h) => (
              <div key={h} className={s.hour}>
                {String(h).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((d) => (
            <div key={d} className={s.day} data-today={now?.weekday === d} style={{ height: hours.length * hourPx }}>
              {layout(sessions.filter((x) => x.weekday === d)).map((x) => {
                const style = {
                  top: y(toMinutes(x.startTime)) + 2,
                  height: y(toMinutes(x.endTime)) - y(toMinutes(x.startTime)) - 4,
                  ['--lane' as string]: x.lane,
                  ['--lanes' as string]: x.lanes,
                };
                return onSelect ? (
                  <button key={x.id} type="button" className={s.block} style={style} onClick={() => onSelect(x)} aria-label={`${m.days[d]} ${x.startTime} ${x.course.code}`}>
                    {blockBody(x)}
                  </button>
                ) : (
                  <div key={x.id} className={s.block} style={style}>
                    {blockBody(x)}
                  </div>
                );
              })}
              {now && now.weekday === d && now.minutes >= from && now.minutes <= to ? <div className={s.nowLine} style={{ top: y(now.minutes) }} aria-hidden /> : null}
            </div>
          ))}
        </div>
      </div>
      <div className={s.mobile}>
        {days
          .filter((d) => sessions.some((x) => x.weekday === d))
          .map((d) => (
            <div key={d} className={s.listDay}>
              <h3>{m.days[d]}</h3>
              <div style={{ display: 'grid', gap: 6 }}>
                {sessions
                  .filter((x) => x.weekday === d)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime))
                  .map((x) =>
                    onSelect ? (
                      <button key={x.id} type="button" className={s.block} style={{ position: 'static', width: '100%' }} onClick={() => onSelect(x)}>
                        {blockBody(x)}
                      </button>
                    ) : (
                      <div key={x.id} className={s.block} style={{ position: 'static', width: '100%' }}>
                        {blockBody(x)}
                      </div>
                    ),
                  )}
              </div>
            </div>
          ))}
      </div>
    </>
  );
}
