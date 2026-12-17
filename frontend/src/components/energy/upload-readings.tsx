'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Upload } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useErrorText } from '@/components/ui/use-error';

type Result = { accepted: number; rejected: number; errors: { line: number; value: string; reason: string }[] };

export function UploadReadings({ buildings }: { buildings: { id: string; label: string }[] }) {
  const { m } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [building, setBuilding] = useState(buildings[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  return (
    <>
      <Button variant="primary" onClick={() => { setOpen(true); setResult(null); setError(null); setFile(null); }}>
        <Upload size={16} aria-hidden />
        {m.energy.upload}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.energy.uploadTitle} description={m.energy.uploadLead}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              const csv = await file.text();
              const r = await api<Result>('/energy/readings/upload', { method: 'POST', body: { buildingId: building, filename: file.name, csv } });
              setResult(r);
              router.refresh();
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {error ? <Notice tone="bad" live>{error}</Notice> : null}
          {result ? (
            <>
              <Notice tone={result.rejected ? 'warn' : 'ok'} live>
                {fill(m.energy.uploadDone, { accepted: result.accepted, rejected: result.rejected })}
              </Notice>
              {result.errors.length ? (
                <div className={ui.tableWrap} style={{ maxHeight: 200, overflow: 'auto' }} tabIndex={0}>
                  <table className={ui.table}>
                    <caption className="visually-hidden">{m.energy.rejectedRows}</caption>
                    <tbody>
                      {result.errors.slice(0, 50).map((x) => (
                        <tr key={x.line}>
                          <td>{fill(m.energy.line, { n: x.line })}</td>
                          <td dir="ltr"><code>{x.value}</code></td>
                          <td>{(m.energy as Record<string, string>)[`reason_${x.reason}`] ?? x.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          ) : null}
          <Field label={m.energy.pickBuilding} htmlFor="r-b">
            <Select id="r-b" value={building} onChange={(e) => setBuilding(e.target.value)}>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>{b.label}</option>
              ))}
            </Select>
          </Field>
          <Field label={m.energy.uploadFile} htmlFor="r-f">
            <Input id="r-f" type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          </Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.close}</Button>
            <Button type="submit" variant="primary" busy={busy} disabled={!file || !building}>
              {m.energy.upload}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
