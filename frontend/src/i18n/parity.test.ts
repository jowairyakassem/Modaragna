import { describe, expect, it } from 'vitest';
import { en } from './en';
import { ar } from './ar';

type Tree = { [k: string]: string | Tree };
const leaves = (t: Tree, prefix = ''): [string, string][] =>
  Object.entries(t).flatMap(([k, v]) => (typeof v === 'string' ? [[`${prefix}${k}`, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('English and Arabic text', () => {
  const E = new Map(leaves(en as unknown as Tree));
  const A = new Map(leaves(ar as unknown as Tree));

  it('has the same keys in both languages', () => {
    expect([...A.keys()].filter((k) => !E.has(k))).toEqual([]);
    expect([...E.keys()].filter((k) => !A.has(k))).toEqual([]);
  });

  it('uses the same {placeholders} in both languages', () => {
    const mismatched = [...E].filter(([k, v]) => placeholders(v).join() !== placeholders(A.get(k) ?? '').join()).map(([k]) => k);
    expect(mismatched).toEqual([]);
  });

  it('has no empty strings', () => {
    expect([...E, ...A].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });

  it('actually translates: Arabic text contains Arabic letters', () => {
    // Names and codes may stay Latin; everything else should be Arabic.
    const allowedLatin = new Set(['common.appName', 'settings.english', 'nav.language', 'twin.north', 'campusAdmin.planX', 'campusAdmin.planY', 'reports.exportPdf', 'reports.exportCsv']);
    const untranslated = [...A].filter(([k, v]) => !allowedLatin.has(k) && /[A-Za-z]{3}/.test(v) && !/[؀-ۿ]/.test(v)).map(([k]) => k);
    expect(untranslated).toEqual([]);
  });
});
