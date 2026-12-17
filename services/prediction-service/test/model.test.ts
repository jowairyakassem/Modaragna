import { describe, expect, it } from 'vitest';
import { errorPercent, predictNextHour, seasonalMean, type Point } from '../src/model.js';

const SLOT = 15 * 60_000;
const DAY = 86_400_000;
function weeksOf(value: (t: Date) => number, now: Date, days = 28): Point[] {
  const out: Point[] = [];
  const start = Math.floor(now.getTime() / SLOT) * SLOT - days * DAY;
  for (let t = start; t < now.getTime(); t += SLOT) out.push({ t: new Date(t), avg: value(new Date(t)) });
  return out;
}

describe('prediction model', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  it('repeats a stable weekly pattern', () => {
    const h = weeksOf((t) => (t.getUTCHours() === 10 ? 80 : 20), now);
    expect(predictNextHour(h, 80, now)).toBeCloseTo(80, 5);
    // A quieter morning than usual pulls the forecast down by half the gap.
    expect(predictNextHour(h, 40, now)).toBeCloseTo(60, 5);
  });
  it('carries half of today’s deviation into the next hour', () => {
    const h = weeksOf(() => 40, now);
    expect(predictNextHour(h, 60, now)).toBeCloseTo(50, 5);
  });
  it('falls back to the current count without history', () => {
    expect(predictNextHour([], 33, now)).toBe(33);
    expect(seasonalMean([], now, 4)).toBeNull();
  });
  it('never predicts a negative count', () => {
    const h = weeksOf(() => 5, now);
    expect(predictNextHour(h, -100, now)).toBe(0);
  });
  it('uses any recent day when the same weekday is missing', () => {
    const h = weeksOf(() => 12, now, 5);
    expect(seasonalMean(h, now, 4)).toBe(12);
  });
  it('measures error as a percentage of capacity', () => {
    expect(errorPercent([{ predicted: 50, actual: 40, capacity: 100 }, { predicted: 10, actual: 30, capacity: 200 }])).toBeCloseTo(10, 5);
    expect(errorPercent([])).toBeNull();
  });
});
