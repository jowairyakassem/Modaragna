import { describe, expect, it } from 'vitest';
import { overlaps, toMin, toTime } from '../src/time.js';
describe('time helpers', () => {
  it('converts both ways', () => {
    expect(toMin('10:30')).toBe(630);
    expect(toTime(630)).toBe('10:30');
    expect(toTime(5)).toBe('00:05');
  });
  it('treats back-to-back sessions as not clashing', () => {
    expect(overlaps({ start: 600, end: 690 }, { start: 690, end: 780 })).toBe(false);
    expect(overlaps({ start: 600, end: 690 }, { start: 660, end: 750 })).toBe(true);
    expect(overlaps({ start: 600, end: 900 }, { start: 660, end: 700 })).toBe(true);
  });
});
