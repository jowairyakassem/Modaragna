import { campusClock } from '@modaragna/contracts';

/**
 * Unusual laboratory usage, decided by a plain statistical rule rather than a model,
 * so that every alert can be explained: "N entries this hour, against a usual
 * M ± SD for this weekday and hour over the last four weeks".
 *
 * A lab is flagged when the current hour has at least MIN_ENTRIES granted entries
 * and that count is above mean + 3·sd of the same campus-local weekday-and-hour
 * slot in the 28 days before. Hours with no entries count as zero.
 */
export const UNUSUAL_MIN_ENTRIES = 5;
export const UNUSUAL_SIGMA = 3;
const WEEKS = 4;

export type HourCount = { spaceId: string; spaceName: string; hour: Date | string; n: number };
export type UnusualHit = { spaceId: string; spaceName: string; entries: number; usualMean: number; usualSd: number; threshold: number; weeksCompared: number; slot: string };

export function unusualUsage(history: HourCount[], hourStart: Date, tz: string): UnusualHit[] {
  const slotOf = (d: Date) => {
    const c = campusClock(d, tz);
    return `${c.weekday} ${String(Math.floor(c.minute / 60)).padStart(2, '0')}:00`;
  };
  const current = slotOf(hourStart);
  const nowMs = hourStart.getTime();
  const bySpace = new Map<string, { name: string; now: number; past: number[] }>();
  for (const row of history) {
    const at = new Date(row.hour);
    const entry = bySpace.get(row.spaceId) ?? { name: row.spaceName, now: 0, past: [] };
    bySpace.set(row.spaceId, entry);
    if (at.getTime() === nowMs) entry.now += row.n;
    else if (at.getTime() < nowMs && slotOf(at) === current) entry.past.push(row.n);
  }
  const hits: UnusualHit[] = [];
  for (const [spaceId, { name, now, past }] of bySpace) {
    if (now < UNUSUAL_MIN_ENTRIES) continue;
    const samples = [...past, ...Array(Math.max(0, WEEKS - past.length)).fill(0)];
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const sd = Math.sqrt(samples.reduce((a, b) => a + (b - mean) ** 2, 0) / samples.length);
    const threshold = mean + UNUSUAL_SIGMA * sd;
    if (now > threshold)
      hits.push({ spaceId, spaceName: name, entries: now, usualMean: round(mean), usualSd: round(sd), threshold: round(threshold), weeksCompared: samples.length, slot: current });
  }
  return hits.sort((a, b) => b.entries - a.entries || a.spaceId.localeCompare(b.spaceId));
}

const round = (x: number) => Math.round(x * 100) / 100;
