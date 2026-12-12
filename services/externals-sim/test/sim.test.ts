import { describe, expect, it } from 'vitest';
import { campusHour, expectedPeople } from '../src/curves.js';
import { avatarSvg, observed, signatureFor, SIGNATURE_DIM } from '../src/signatures.js';

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe('simulated occupancy', () => {
  // 2026-12-14 is a Monday; 10:00 UTC is 12:00 in Cairo.
  const mondayNoon = new Date('2026-12-14T10:00:00Z');

  it('reads the hour in campus time', () => {
    expect(campusHour(mondayNoon, 'Africa/Cairo')).toEqual({ hour: 12, weekday: 1 });
  });

  it('is deterministic for a camera and minute', () => {
    expect(expectedPeople('cam-1', 200, 'cafeteria', mondayNoon)).toBe(expectedPeople('cam-1', 200, 'cafeteria', mondayNoon));
  });

  it('stays between zero and a little over capacity', () => {
    for (let h = 0; h < 24; h++) {
      const n = expectedPeople('cam-2', 120, 'library', new Date(Date.UTC(2026, 11, 14, h)));
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(120 * 1.5);
    }
  });

  it('is nearly empty at night and on Friday', () => {
    const night = expectedPeople('cam-3', 300, 'cafeteria', new Date('2026-12-14T01:00:00Z'));
    const friday = expectedPeople('cam-3', 300, 'cafeteria', new Date('2026-12-18T10:45:00Z'));
    const lunch = expectedPeople('cam-3', 300, 'cafeteria', new Date('2026-12-14T10:45:00Z'));
    expect(night).toBeLessThan(lunch / 10);
    expect(friday).toBeLessThan(lunch / 5);
  });
});

describe('simulated face signatures', () => {
  it('gives each student a stable unit vector', () => {
    const s = signatureFor('20260001');
    expect(s).toHaveLength(SIGNATURE_DIM);
    expect(Math.hypot(...s)).toBeCloseTo(1, 6);
    expect(signatureFor('20260001')).toEqual(s);
  });

  it('keeps a noisy capture closer to its owner than to anyone else', () => {
    const owner = signatureFor('20260001');
    const other = signatureFor('20260002');
    const seen = observed(owner, 0.05, 7);
    expect(cosine(seen, owner)).toBeGreaterThan(cosine(seen, other));
  });

  it('draws avatars with initials only and no markup from the name', () => {
    expect(avatarSvg('Ahmed Ali', '20260001')).toContain('>AA</text>');
    const svg = avatarSvg('<b>Ahmed</b> Ali', '20260001');
    expect(svg).not.toContain('<b>');
    expect(svg.match(/<text[^>]*>([^<]*)<\/text>/)![1]).toBe('A');
  });
});
