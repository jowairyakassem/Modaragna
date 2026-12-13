import { describe, expect, it } from 'vitest';
import { toCsv, toPdf, type ReportDoc } from '../src/render.js';

const doc: ReportDoc = {
  title: 'Utilization report',
  subtitle: '2026-11-01 to 2026-11-30',
  notes: [],
  tables: [{ title: 'Areas', columns: [{ key: 'name', label: 'Name' }, { key: 'avg', label: 'Average', align: 'right' }], rows: [{ name: 'المكتبة, "Main"', avg: 42.25 }, { name: '=HYPERLINK("x")', avg: null }] }],
};

describe('report export (FR 13.5)', () => {
  it('writes CSV with a BOM, quoting and formula neutralisation', () => {
    const csv = toCsv(doc);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"المكتبة, ""Main"""');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
  it('writes a PDF', async () => {
    const pdf = await toPdf(doc);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(800);
  });
});
