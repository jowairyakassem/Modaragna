'use client';

import { useId, useRef, useState } from 'react';
import { useI18n } from '@/i18n/client';
import { ui } from '@/components/ui';
import { useSeenOnce } from '@/lib/motion';
import s from './chart.module.css';

/** Single-series vertical bars with a hover tooltip and a table view. */
export function BarChart({
  data,
  color = 'var(--series-1)',
  height = 200,
  formatY = (v) => String(Math.round(v)),
  ariaLabel,
  valueLabel,
}: {
  data: { label: string; v: number | null; note?: string }[];
  color?: string;
  height?: number;
  formatY?: (v: number) => string;
  ariaLabel: string;
  valueLabel: string;
}) {
  const { m } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const ref = useRef<SVGSVGElement>(null);
  const titleId = useId();
  const { ref: seenRef, seen } = useSeenOnce<HTMLDivElement>();
  if (!data.length) return <div className={s.empty}>{m.common.notAvailable}</div>;
  const W = 720;
  const H = height;
  const pad = { l: 44, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...data.map((d) => d.v ?? 0)) * 1.1;
  const p = 10 ** Math.floor(Math.log10(max));
  const yMax = Math.ceil(max / p) * p;
  const bw = (W - pad.l - pad.r) / data.length;
  const barW = Math.max(2, Math.min(28, bw - 2));
  const y = (v: number) => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
  const every = Math.ceil(data.length / 8);

  return (
    <div className={s.wrap} ref={seenRef} data-seen={seen}>
      {table ? (
        <div className={`${s.table} ${ui.tableWrap}`} tabIndex={0}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th>{m.common.date}</th>
                <th className={ui.num}>{valueLabel}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <td>{d.label}</td>
                  <td className={ui.num}>{d.v === null ? '—' : formatY(d.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg ref={ref} className={s.svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={titleId} onPointerLeave={() => setHover(null)} direction="ltr">
          <title id={titleId}>{ariaLabel}</title>
          <g className={s.grid}>
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <line key={f} x1={pad.l} x2={W - pad.r} y1={y(f * yMax)} y2={y(f * yMax)} />
            ))}
          </g>
          {[0, 0.5, 1].filter((f, i, all) => all.findIndex((g) => formatY(g * yMax) === formatY(f * yMax)) === i).map((f) => (
            <text key={f} className={s.axis} x={pad.l - 8} y={y(f * yMax) + 4} textAnchor="end">
              {formatY(f * yMax)}
            </text>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + bw * i + bw / 2;
            const v = d.v ?? 0;
            const h = Math.max(0, y(0) - y(v));
            const r = Math.min(4, barW / 2, h);
            const top = y(v);
            const left = cx - barW / 2;
            return (
              <g key={d.label} onPointerEnter={() => setHover(i)}>
                <rect x={pad.l + bw * i} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
                {d.v !== null && h > 0 ? (
                  <path
                    d={`M${left},${y(0)} V${top + r} Q${left},${top} ${left + r},${top} H${left + barW - r} Q${left + barW},${top} ${left + barW},${top + r} V${y(0)} Z`}
                    fill={color}
                    className={s.bar}
                    style={{ transition: `transform 600ms var(--ease) ${Math.min(i * 14, 400)}ms, opacity 150ms` }}
                    opacity={hover === null || hover === i ? 1 : 0.55}
                  />
                ) : null}
                {i % every === 0 ? (
                  <text className={s.axis} x={cx} y={H - 6} textAnchor="middle">
                    {d.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          <line className={s.baseline} x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
        </svg>
      )}
      {!table && hover !== null && data[hover] ? (
        <div className={s.tooltip} style={{ left: `${((pad.l + bw * hover + bw / 2) / W) * 100}%`, top: `${(y(data[hover]!.v ?? 0) / H) * 100}%` }}>
          <strong>{data[hover]!.label}</strong>
          {valueLabel}: {data[hover]!.v === null ? '—' : formatY(data[hover]!.v!)}
          {data[hover]!.note ? <div>{data[hover]!.note}</div> : null}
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
