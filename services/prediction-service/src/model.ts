/**
 * Next-hour occupancy model.
 *
 * seasonal(t) = mean count in the same 15-minute slots on the same weekday over the
 * last 4 weeks (falling back to the same time on any day of the last 7 days).
 * prediction  = seasonal(next hour) + 0.5 × (current − seasonal(now))
 *
 * The second term carries today's deviation (an exam week, a closed cafeteria) into
 * the next hour, damped by half because such deviations fade.
 */
export type Point = { t: Date; avg: number };

const SLOT_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

export function seasonalMean(history: Point[], at: Date, slots: number): number | null {
  const sameWeekday: number[] = [];
  const anyDay: number[] = [];
  const atMs = Math.floor(at.getTime() / SLOT_MS) * SLOT_MS;
  const byTime = new Map(history.map((p) => [p.t.getTime(), p.avg]));
  for (let s = 0; s < slots; s++) {
    for (let w = 1; w <= 4; w++) {
      const v = byTime.get(atMs + s * SLOT_MS - w * 7 * DAY_MS);
      if (v !== undefined) sameWeekday.push(v);
    }
    for (let d = 1; d <= 7; d++) {
      const v = byTime.get(atMs + s * SLOT_MS - d * DAY_MS);
      if (v !== undefined) anyDay.push(v);
    }
  }
  const pick = sameWeekday.length >= slots ? sameWeekday : anyDay;
  if (!pick.length) return null;
  return pick.reduce((a, b) => a + b, 0) / pick.length;
}

export function predictNextHour(history: Point[], current: number | null, now: Date): number | null {
  const next = seasonalMean(history, now, 4); // the coming hour: four 15-minute slots from now
  const nowSeasonal = seasonalMean(history, now, 1);
  if (next === null) return current;
  const deviation = current !== null && nowSeasonal !== null ? current - nowSeasonal : 0;
  return Math.max(0, next + 0.5 * deviation);
}

/** Mean absolute error as a percentage of capacity (FR 6.4, NFR6). */
export function errorPercent(rows: { predicted: number; actual: number; capacity: number }[]): number | null {
  const valid = rows.filter((r) => r.capacity > 0);
  if (!valid.length) return null;
  return (valid.reduce((a, r) => a + Math.abs(r.predicted - r.actual) / r.capacity, 0) / valid.length) * 100;
}
