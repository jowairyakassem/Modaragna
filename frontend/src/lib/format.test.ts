import { describe, expect, it } from 'vitest';
import { clip, fill, makeFormat } from './format';

describe('fill', () => {
  it('replaces placeholders and leaves unknown ones visible', () => {
    expect(fill('{a} of {b}', { a: 1, b: 'two' })).toBe('1 of two');
    expect(fill('{missing}', {})).toContain('missing');
  });
});

describe('clip', () => {
  it('keeps short text as it is', () => expect(clip('short text', 50)).toBe('short text'));
  it('cuts at a word boundary and adds an ellipsis', () => {
    const out = clip('Federated learning trains one shared model across many devices without collecting data', 40);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(41);
    expect(out).not.toMatch(/\s…$/);
    expect('Federated learning trains one shared model across many devices'.startsWith(out.slice(0, -1))).toBe(true);
  });
});

describe('makeFormat', () => {
  it('shows campus time (Cairo) with Latin digits in both languages', () => {
    const at = '2026-12-12T08:00:00Z'; // 10:00 in Cairo
    expect(makeFormat('en').time(at)).toMatch(/10:00/);
    expect(makeFormat('ar').time(at)).toMatch(/10:00/);
    expect(makeFormat('ar').number(1270)).toMatch(/1,?270/);
  });
});
