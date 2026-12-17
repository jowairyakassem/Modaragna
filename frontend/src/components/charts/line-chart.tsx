'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/i18n/client';
import { ui } from '@/components/ui';
import { useSeenOnce } from '@/lib/motion';
import s from './chart.module.css';

export type Series = { key: string; label: string; color: string; dashed?: boolean; points: { t: number; v: number | null }[] };

function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => n <= x) ?? 10;
  return step * p;
}

/**
 * One y-axis line chart with a crosshair tooltip, a legend when there are two or more
 * series, and a table view. Gaps (null) break the line instead of drawing to zero.
 */
export function LineChart({
  series,
  height = 240,
  yMax: fixedMax,
  formatY = (v) => String(Math.round(v)),
  formatX,
  formatTooltipX,
  ariaLabel,
  markers,
}: {
  series: Series[];
  height?: number;
  yMax?: number;
  formatY?: (v: number) => string;
  formatX: (t: number) => string;
  formatTooltipX?: (t: number) => string;
  ariaLabel: string;
  markers?: { y: number; label: string }[];
}) {
  const { m } = useI18n();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const titleId = useId();
  const { ref: seenRef, seen } = useSeenOnce<HTMLDivElement>();
  const W = 720;
  const H = height;
  const pad = { l: 44, r: 12, t: 10, b: 26 };

  const { ts, tMin, tMax, yMax } = useMemo(() => {
    const all = [...new Set(series.flatMap((x) => x.points.map((p) => p.t)))].sort((a, b) => a - b);
    const vmax = Math.max(0, ...series.flatMap((x) => x.points.map((p) => p.v ?? 0)), ...(markers ?? []).map((mk) => mk.y));
    return { ts: all, tMin: all[0] ?? 0, tMax: all[all.length - 1] ?? 1, yMax: fixedMax ?? niceMax(vmax * 1.1) };
  }, [series, fixedMax, markers]);

  if (!ts.length) return <div className={s.empty}>{m.common.notAvailable}</div>;

  const x = (t: number) => pad.l + ((t - tMin) / Math.max(1, tMax - tMin)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
  // Small counts would print the same rounded label twice (1, 1); keep only ticks with distinct labels.
  const ticksY = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax).filter((v, i, all) => all.findIndex((w) => formatY(w) === formatY(v)) === i);
  const tickCount = Math.min(6, ts.length);
  const ticksX = Array.from({ length: tickCount }, (_, i) => tMin + ((tMax - tMin) * i) / Math.max(1, tickCount - 1));

  const path = (pts: Series['points']) => {
    let d = '';
    let pen = false;
    for (const p of pts) {
      if (p.v === null) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < ts.length; i++) if (Math.abs(x(ts[i]!) - px) < Math.abs(x(ts[best]!) - px)) best = i;
    setHover(best);
  };
  const ht = hover === null ? null : ts[hover]!;
  const valueAt = (se: Series, t: number) => se.points.find((p) => p.t === t)?.v ?? null;

  return (
    <div className={s.wrap} ref={seenRef} data-seen={seen}>
      {series.length >= 2 ? (
        <div className={s.legend}>
          {series.map((se) => (
            <span key={se.key} className={s.legendItem}>
              <span className={s.legendLine} data-dashed={!!se.dashed} style={{ borderColor: se.color }} />
              {se.label}
            </span>
          ))}
        </div>
      ) : null}
      {table ? (
        <div className={`${s.table} ${ui.tableWrap}`} tabIndex={0}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th>{m.common.time}</th>
                {series.map((se) => (
                  <th key={se.key} className={ui.num}>
                    {se.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ts.map((t) => (
                <tr key={t}>
                  <td>{(formatTooltipX ?? formatX)(t)}</td>
                  {series.map((se) => {
                    const v = valueAt(se, t);
                    return (
                      <td key={se.key} className={ui.num}>
                        {v === null ? '—' : formatY(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg
          ref={ref}
          className={s.svg}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-labelledby={titleId}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          direction="ltr"
        >
          <title id={titleId}>{ariaLabel}</title>
          <g className={s.grid}>
            {ticksY.map((v) => (
              <line key={v} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
            ))}
          </g>
          {ticksY.map((v) => (
            <text key={v} className={s.axis} x={pad.l - 8} y={y(v) + 4} textAnchor="end">
              {formatY(v)}
            </text>
          ))}
          {ticksX.map((t, i) => (
            <text key={i} className={s.axis} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === ticksX.length - 1 ? 'end' : 'middle'}>
              {formatX(t)}
            </text>
          ))}
          <line className={s.baseline} x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
          {(markers ?? []).map((mk) => (
            <g key={mk.label}>
              <line x1={pad.l} x2={W - pad.r} y1={y(mk.y)} y2={y(mk.y)} stroke="var(--text-3)" strokeDasharray="2 4" />
              <text className={s.axis} x={W - pad.r} y={y(mk.y) - 4} textAnchor="end">
                {mk.label}
              </text>
            </g>
          ))}
          <g className={s.draw}>
          {series.map((se) => (
            <path key={se.key} d={path(se.points)} fill="none" stroke={se.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={se.dashed ? '5 4' : undefined} />
          ))}
          </g>
          {ht !== null ? (
            <g>
              <line className={s.cross} x1={x(ht)} x2={x(ht)} y1={pad.t} y2={H - pad.b} />
              {series.map((se) => {
                const v = valueAt(se, ht);
                return v === null ? null : <circle key={se.key} cx={x(ht)} cy={y(v)} r={4} fill={se.color} stroke="var(--paper)" strokeWidth={2} />;
              })}
            </g>
          ) : null}
        </svg>
      )}
      {!table && ht !== null ? (
        <div className={s.tooltip} style={{ left: `${(x(ht) / W) * 100}%`, top: 0 }}>
          <strong>{(formatTooltipX ?? formatX)(ht)}</strong>
          {series.map((se) => {
            const v = valueAt(se, ht);
            return (
              <div key={se.key} className={s.swatchRow}>
                <span className={s.swatch} style={{ background: se.color }} />
                {se.label}: {v === null ? '—' : formatY(v)}
              </div>
            );
          })}
        </div>
      ) : null}
      <div className={s.foot}>
        <button type="button" className={s.toggle} onClick={() => setTable((v) => !v)}>
          {table ? m.common.viewChart : m.common.viewTable}
        </button>
      </div>
    </div>
  );
}
