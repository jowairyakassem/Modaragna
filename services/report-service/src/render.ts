import PDFDocument from 'pdfkit';

export type Table = { title: string; columns: { key: string; label: string; align?: 'left' | 'right' }[]; rows: Record<string, unknown>[] };
export type ReportDoc = { title: string; subtitle: string; notes: string[]; tables: Table[] };

const fmt = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(v));

/** RFC 4180 CSV with a UTF-8 BOM so Excel shows Arabic names correctly. */
export function toCsv(doc: ReportDoc): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formulas (CSV injection).
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const parts: string[] = [];
  for (const t of doc.tables) {
    if (doc.tables.length > 1) parts.push(esc(t.title));
    parts.push(t.columns.map((c) => esc(c.label)).join(','));
    for (const r of t.rows) parts.push(t.columns.map((c) => esc(r[c.key])).join(','));
    parts.push('');
  }
  return '﻿' + parts.join('\r\n');
}

export function toPdf(doc: ReportDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 48, info: { Title: doc.title, Author: 'Modaragna' } });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    const ink = '#13294B';
    const muted = '#5B6B82';
    pdf.fillColor(ink).font('Helvetica-Bold').fontSize(9).text('MODARAGNA', { characterSpacing: 1.5 });
    pdf.moveDown(0.4).fontSize(18).text(doc.title);
    pdf.moveDown(0.2).font('Helvetica').fontSize(10).fillColor(muted).text(doc.subtitle);
    for (const n of doc.notes) pdf.moveDown(0.3).fontSize(9).text(n);
    const width = pdf.page.width - 96;
    for (const t of doc.tables) {
      pdf.moveDown(1).fillColor(ink).font('Helvetica-Bold').fontSize(11).text(t.title);
      pdf.moveDown(0.4);
      const colW = width / t.columns.length;
      const row = (vals: string[], bold: boolean) => {
        if (pdf.y > pdf.page.height - 80) pdf.addPage();
        const y = pdf.y;
        pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(bold ? muted : '#1B2433');
        let h = 0;
        t.columns.forEach((c, i) => {
          const opts = { width: colW - 6, align: c.align ?? 'left' } as const;
          pdf.text(vals[i]!, 48 + i * colW, y, opts);
          h = Math.max(h, pdf.heightOfString(vals[i]!, opts));
        });
        pdf.y = y + h + 5;
        pdf.moveTo(48, pdf.y - 2).lineTo(48 + width, pdf.y - 2).lineWidth(0.4).strokeColor('#DDE2EA').stroke();
      };
      row(t.columns.map((c) => c.label), true);
      for (const r of t.rows) row(t.columns.map((c) => fmt(r[c.key])), false);
      if (!t.rows.length) pdf.font('Helvetica-Oblique').fontSize(9).fillColor(muted).text('No data for this period.', 48);
      pdf.x = 48;
    }
    pdf.moveDown(2).font('Helvetica').fontSize(7.5).fillColor(muted).text(`Generated ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`, 48);
    pdf.end();
  });
}
