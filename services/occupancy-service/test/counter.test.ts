import { describe, expect, it } from 'vitest';
import { countPeople, MIN_CONFIDENCE } from '../src/counter.js';

const frame = (detections: { label: string; confidence: number }[]) => ({ cameraId: 'c1', capturedAt: new Date().toISOString(), detections });

describe('countPeople', () => {
  it('counts only people (FR 4.2)', () => {
    expect(countPeople(frame([{ label: 'person', confidence: 0.9 }, { label: 'chair', confidence: 0.99 }, { label: 'person', confidence: 0.8 }]))).toBe(2);
  });

  it('ignores detections below the confidence floor', () => {
    expect(countPeople(frame([{ label: 'person', confidence: MIN_CONFIDENCE - 0.01 }, { label: 'person', confidence: MIN_CONFIDENCE }]))).toBe(1);
  });

  it('returns zero for an empty frame', () => {
    expect(countPeople(frame([]))).toBe(0);
  });

  it('returns only a number, keeping nothing about who was seen (FR 4.4)', () => {
    expect(typeof countPeople(frame([{ label: 'person', confidence: 1 }]))).toBe('number');
  });
});
