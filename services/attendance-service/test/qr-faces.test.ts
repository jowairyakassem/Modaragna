import { describe, expect, it } from 'vitest';
import { checkCode, codeFor, newSecret } from '../src/qr.js';
import { cosine, matchFace } from '../src/faces.js';

describe('rotating QR codes (FR 15.7)', () => {
  const secret = newSecret();
  const occ = '7f1c3c5e-1111-4a1a-9a1a-000000000001';
  const t0 = 1_800_000_000_000;
  it('accepts the current code and the previous one (grace)', () => {
    const c = codeFor(secret, occ, t0);
    expect(checkCode(secret, occ, c.code, t0)).toBe('valid');
    expect(checkCode(secret, occ, c.code, t0 + 30_000)).toBe('valid');
    expect(checkCode(secret, occ, c.short, t0)).toBe('valid');
  });
  it('reports an old code as expired', () => {
    const c = codeFor(secret, occ, t0);
    expect(checkCode(secret, occ, c.code, t0 + 5 * 60_000)).toBe('expired');
    expect(checkCode(secret, occ, c.short, t0 + 3 * 60_000)).toBe('expired');
  });
  it('refuses a code from another session or a forged one', () => {
    const other = codeFor(secret, '7f1c3c5e-1111-4a1a-9a1a-000000000002', t0);
    expect(checkCode(secret, occ, other.code, t0)).toBe('invalid');
    expect(checkCode(secret, occ, 'ABCDEF', t0)).toBe('invalid');
    expect(checkCode(secret, occ, '123.XYZ', t0)).toBe('invalid');
    expect(checkCode(newSecret(), occ, codeFor(secret, occ, t0).code, t0)).toBe('invalid');
  });
});

describe('face matching (FR 15.3, 15.4)', () => {
  const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));
  const a = unit([1, 0, 0, 0]);
  const b = unit([0, 1, 0, 0]);
  it('matches the closest enrolled student above the threshold', () => {
    expect(matchFace(unit([0.95, 0.1, 0.05, 0]), [{ studentId: 'a', signature: a }, { studentId: 'b', signature: b }])).toBe('a');
  });
  it('ignores faces of people not on the roster', () => {
    expect(matchFace(unit([0, 0, 1, 0]), [{ studentId: 'a', signature: a }])).toBeNull();
  });
  it('refuses an ambiguous match', () => {
    const c = unit([1, 0.02, 0, 0]);
    expect(matchFace(unit([1, 0.01, 0, 0]), [{ studentId: 'a', signature: a }, { studentId: 'c', signature: c }])).toBeNull();
  });
  it('computes cosine similarity', () => expect(cosine([1, 0], [0, 1])).toBe(0));
});
