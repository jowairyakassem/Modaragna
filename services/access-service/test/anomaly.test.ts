import { describe, expect, it } from 'vitest';
import { unusualUsage } from '../src/anomaly.js';

const hour = new Date('2026-12-16T10:00:00Z'); // a Wednesday
const weeksAgo = (w: number) => new Date(hour.getTime() - w * 7 * 86400_000);

describe('unusual lab usage', () => {
  it('flags a lab used far above its usual level for this weekday and hour', () => {
    const history = [
      ...[1, 2, 3, 4].map((w) => ({ spaceId: 'L1', spaceName: 'Chem', hour: weeksAgo(w), n: 2 })),
      { spaceId: 'L1', spaceName: 'Chem', hour, n: 12 },
    ];
    const [hit] = unusualUsage(history, hour, 'Africa/Cairo');
    expect(hit).toMatchObject({ spaceId: 'L1', entries: 12, usualMean: 2, usualSd: 0, weeksCompared: 4 });
  });
  it('stays quiet for normal busy labs and for small numbers', () => {
    const busy = [...[1, 2, 3, 4].map((w) => ({ spaceId: 'L2', spaceName: 'Bio', hour: weeksAgo(w), n: 20 + w })), { spaceId: 'L2', spaceName: 'Bio', hour, n: 24 }];
    expect(unusualUsage(busy, hour, 'Africa/Cairo')).toEqual([]);
    expect(unusualUsage([{ spaceId: 'L3', spaceName: 'X', hour, n: 4 }], hour, 'Africa/Cairo')).toEqual([]);
  });
  it('ignores other hours of the week', () => {
    const otherHour = new Date(hour.getTime() - 7 * 86400_000 + 3600_000);
    const h = [{ spaceId: 'L4', spaceName: 'Y', hour: otherHour, n: 50 }, { spaceId: 'L4', spaceName: 'Y', hour, n: 6 }];
    expect(unusualUsage(h, hour, 'Africa/Cairo')[0]?.usualMean).toBe(0);
  });
});
