'use client';

import { useI18n } from '@/i18n/client';
import { pick } from '@/lib/pick';
import type { AreaStatus, TwinBuilding } from '@/lib/types';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { STATUS_FILL, STATUS_ICON } from './status';
import s from './twin.module.css';

const ORDER: AreaStatus[] = ['empty', 'normal', 'near_full', 'full', 'unavailable'];

/**
 * The campus drawn like an architect's site plan: building footprints on a fine grid,
 * filled by current occupancy, with the next-hour forecast as a bar along each footprint.
 */
export function CampusPlan({ buildings, selected, onSelect }: { buildings: TwinBuilding[]; selected: string | null; onSelect: (id: string) => void }) {
  const { m, locale } = useI18n();
  // Frame the drawing around the buildings, leaving room for the north arrow and scale bar.
  const minX = Math.max(0, Math.min(...buildings.map((b) => b.planX)) - 60);
  const minY = Math.max(0, Math.min(...buildings.map((b) => b.planY)) - 50);
  const maxX = Math.max(minX + 600, ...buildings.map((b) => b.planX + b.planW + 110));
  const maxY = Math.max(minY + 400, ...buildings.map((b) => b.planY + b.planH + 110));
  const grid = [];
  for (let x = Math.floor(minX / 25) * 25; x <= maxX; x += 25) grid.push(<line key={`x${x}`} x1={x} y1={minY} x2={x} y2={maxY} className={x % 100 === 0 ? s.gridMajor : s.gridMinor} />);
  for (let y = Math.floor(minY / 25) * 25; y <= maxY; y += 25) grid.push(<line key={`y${y}`} x1={minX} y1={y} x2={maxX} y2={y} className={y % 100 === 0 ? s.gridMajor : s.gridMinor} />);

  return (
    <div className={s.planWrap}>
      <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} className={s.plan} role="group" aria-label={m.twin.plan} direction="ltr">
        <defs>
          <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="var(--occ-unavailable)" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="var(--line-strong)" strokeWidth="2" />
          </pattern>
        </defs>
        <g>{grid}</g>
        {buildings.map((b) => {
          const Icon = STATUS_ICON[b.status];
          const dark = b.status === 'full';
          const isSel = selected === b.id;
          const label = `${pick(locale, b.name, b.nameAr)}: ${m.status[b.status]}${b.percent !== null ? `, ${b.percent}%` : ''}`;
          const fc = b.prediction ? Math.min(1, b.prediction.percent / 100) : null;
          return (
            <g
              key={b.id}
              className={s.building}
              data-selected={isSel}
              role="button"
              tabIndex={0}
              aria-pressed={isSel}
              aria-label={label}
              onClick={() => onSelect(b.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(b.id);
                }
              }}
            >
              {/* offset outline, like the second line of a drafted wall */}
              <rect x={b.planX + 5} y={b.planY + 5} width={b.planW} height={b.planH} className={s.shadowLine} />
              <rect x={b.planX} y={b.planY} width={b.planW} height={b.planH} style={{ fill: STATUS_FILL[b.status] }} className={s.footprint} />
              <text x={b.planX + 12} y={b.planY + 28} className={dark ? s.codeLight : s.code}>
                {b.code}
              </text>
              <text x={b.planX + 12} y={b.planY + 64} className={dark ? s.pctLight : s.pct}>
                <AnimatedNumber value={b.percent} suffix="%" />
              </text>
              <g transform={`translate(${b.planX + b.planW - 34}, ${b.planY + 10})`} className={dark ? s.iconLight : s.icon}>
                <Icon size={22} aria-hidden />
              </g>
              {fc !== null ? (
                <g>
                  <rect x={b.planX} y={b.planY + b.planH + 10} width={b.planW} height={4} className={s.fcTrack} />
                  <rect x={b.planX} y={b.planY + b.planH + 10} width={b.planW} height={4} className={s.fcFill} data-low={b.prediction?.lowConfidence} style={{ transform: `scaleX(${fc})` }} />
                  <text x={b.planX} y={b.planY + b.planH + 34} className={s.fcLabel}>
                    {m.twin.forecast} <AnimatedNumber value={b.prediction!.percent} suffix="%" />{b.prediction!.lowConfidence ? ` · ${m.status.lowConfidence}` : ''}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}
        <g transform={`translate(${maxX - 50}, ${maxY - 70})`} className={s.north} aria-hidden>
          <path d="M0 -22 L10 8 L0 2 L-10 8 Z" />
          <text x={0} y={26} textAnchor="middle">
            {m.twin.north}
          </text>
        </g>
        <g transform={`translate(${minX + 30}, ${maxY - 30})`} className={s.scale} aria-hidden>
          <line x1={0} y1={0} x2={200} y2={0} />
          <line x1={0} y1={-6} x2={0} y2={6} />
          <line x1={100} y1={-4} x2={100} y2={4} />
          <line x1={200} y1={-6} x2={200} y2={6} />
          <text x={0} y={20}>0</text>
          <text x={200} y={20} textAnchor="end">
            100 m
          </text>
        </g>
      </svg>
      <ul className={s.legend} aria-label={m.twin.legend}>
        {ORDER.map((st) => {
          const Icon = STATUS_ICON[st];
          return (
            <li key={st}>
              <svg width="14" height="14" aria-hidden>
                <rect width="14" height="14" rx="2" fill={STATUS_FILL[st]} stroke="var(--ink)" strokeWidth="1" />
              </svg>
              <Icon size={14} aria-hidden />
              {m.status[st]}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
