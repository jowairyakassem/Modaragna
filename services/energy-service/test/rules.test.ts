import { describe, expect, it } from 'vitest';
import { evaluate, parseReadingsCsv } from '../src/rules.js';

const t = { lowPercent: 20, highPercent: 80 };
describe('energy rules', () => {
  it('recommends reducing when current and predicted are both low (US56)', () => {
    expect(evaluate({ current: 10, predicted: 15, capacity: 100 }, t)?.kind).toBe('reduce_cooling_lighting');
  });
  it('does not reduce when only one of them is low', () => {
    expect(evaluate({ current: 10, predicted: 30, capacity: 100 }, t)).toBeNull();
    expect(evaluate({ current: 30, predicted: 10, capacity: 100 }, t)).toBeNull();
  });
  it('recommends extra cooling when predicted is above the high threshold (US57)', () => {
    expect(evaluate({ current: 50, predicted: 85, capacity: 100 }, t)?.kind).toBe('prepare_additional_cooling');
  });
  it('uses changed thresholds (US62)', () => {
    expect(evaluate({ current: 17, predicted: 17, capacity: 100 }, { lowPercent: 15, highPercent: 80 })).toBeNull();
  });
  it('ignores buildings without capacity', () => expect(evaluate({ current: 0, predicted: 0, capacity: 0 }, t)).toBeNull());
});

describe('readings CSV', () => {
  it('keeps valid rows and lists invalid ones (US63)', () => {
    const r = parseReadingsCsv('date,kwh\n2026-11-01,1200.5\n2026-11-02,abc\nnot-a-date,5\n2026-11-03,-4\n2026-11-01,9\n\n2026-11-04;1300');
    expect(r.rows).toEqual([{ date: '2026-11-01', kwh: 1200.5 }, { date: '2026-11-04', kwh: 1300 }]);
    expect(r.errors.map((e) => e.reason)).toEqual(['invalid_number', 'invalid_date', 'negative', 'duplicate_date']);
  });
  it('refuses future dates', () => {
    expect(parseReadingsCsv('2999-01-01,5').errors[0]!.reason).toBe('future_date');
  });
});
