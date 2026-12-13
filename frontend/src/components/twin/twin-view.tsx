'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { TwinArea, TwinBuilding } from '@/lib/types';
import { ButtonLink, Panel, ui } from '@/components/ui';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { CampusPlan } from './campus-plan';
import { StatusTag } from './status';
import s from './twin.module.css';

export function TwinView({ buildings, areas, initial, generatedAt }: { buildings: TwinBuilding[]; areas: TwinArea[]; initial: string | null; generatedAt: string }) {
  const { m, f, locale } = useI18n();
  const [sel, setSel] = useState<string | null>(initial ?? buildings[0]?.id ?? null);
  const b = buildings.find((x) => x.id === sel);
  const bAreas = areas.filter((a) => a.buildingId === sel).sort((x, y) => x.floor - y.floor || x.name.localeCompare(y.name));
  return (
    <div className={s.layout}>
      <Panel title={m.twin.plan} description={fill(m.twin.refreshed, { time: f.time(generatedAt) })}>
        <CampusPlan buildings={buildings} selected={sel} onSelect={setSel} />
      </Panel>
      <Panel
        title={b ? pick(locale, b.name, b.nameAr) : m.twin.building}
        description={b ? `${b.code} · ${b.count ?? '—'} / ${b.capacity}` : undefined}
        actions={b ? <StatusTag status={b.status} /> : undefined}
        flush
      >
        {!b ? (
          <p className={ui.hint} style={{ padding: '1rem 1.25rem' }}>
            {m.twin.selectHint}
          </p>
        ) : (
          <>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-live="polite">
              {bAreas.map((a) => {
                const ratio = a.count === null ? 0 : Math.min(1, a.count / a.capacity);
                return (
                  <li key={a.areaId} style={{ padding: '0.75rem 1.25rem', borderBlockEnd: '1px solid var(--line)' }}>
                    <div className={s.areaRow}>
                      <div>
                        <div className={ui.cellMain}>{pick(locale, a.name, a.nameAr)}</div>
                        <div className={ui.cellSub}>
                          {fill(m.twin.floor, { n: a.floor })}
                          {a.unavailableReason ? ` · ${(m.twin as Record<string, string>)[`reason_${a.unavailableReason}`] ?? a.unavailableReason}` : ''}
                        </div>
                      </div>
                      <StatusTag status={a.status} />
                      <div className={s.areaMeter} aria-hidden>
                        <div style={{ width: `${ratio * 100}%` }} />
                      </div>
                      <div className={ui.cellSub}>
                        {m.twin.now}: <AnimatedNumber value={a.count} /> / {a.capacity}
                      </div>
                      <div className={s.areaCount}>
                        {a.prediction ? `${m.twin.forecast}: ${a.prediction.predicted}${a.prediction.lowConfidence ? ` (${m.status.lowConfidence})` : ''}` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div style={{ padding: '1rem 1.25rem', display: 'grid', gap: '0.5rem' }}>
              {b.overcrowdedAreas > 0 ? <span className={ui.hint}>{fill(m.twin.overcrowded, { n: b.overcrowdedAreas })}</span> : null}
              {b.openRecommendations.length > 0 ? (
                <Link href="/energy" className={ui.hint}>
                  {fill(m.twin.recommendations, { n: b.openRecommendations.length })}
                </Link>
              ) : null}
              <ButtonLink href={`/twin/${b.id}`} variant="secondary">
                {m.twin.viewBuilding}
              </ButtonLink>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
