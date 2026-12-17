'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DoorClosed, DoorOpen } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, Tag, Textarea, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

/** Runs the real access decision for a lab, recorded as a simulated attempt. */
export function DoorTry({ spaceId }: { spaceId: string }) {
  const { m } = useI18n();
  const { busy, flash, run } = useSubmit();
  const [out, setOut] = useState<{ decision: string; reason: string } | null>(null);
  return (
    <span className={ui.formRow} style={{ alignItems: 'center', gap: '0.5rem' }}>
      <Button size="small" busy={busy} title={m.access.tryDoorHint} onClick={async () => { const r = await run(() => api<{ decision: string; reason: string }>('/access/attempts', { method: 'POST', body: { spaceId } })); if (r) setOut(r); }}>
        {m.access.tryDoor}
      </Button>
      {out ? (
        <Tag tone={out.decision === 'granted' ? 'ok' : 'bad'} icon={out.decision === 'granted' ? <DoorOpen size={14} /> : <DoorClosed size={14} />}>
          {m.shared.simulated}: {fill(out.decision === 'granted' ? m.access.resultGranted : m.access.resultDenied, { reason: m.access.reasons[out.reason as keyof typeof m.access.reasons] ?? out.reason })}
        </Tag>
      ) : null}
      {flash?.tone === 'bad' ? <Notice tone="bad">{flash.text}</Notice> : null}
    </span>
  );
}

const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function AccessRequestButton({ spaceId, labName }: { spaceId: string; labName: string }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  const now = new Date();
  return (
    <>
      <Button size="small" variant="ghost" onClick={() => { setFlash(null); setOpen(true); }}>{m.access.requestAccess}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={`${m.access.requestTitle}: ${labName}`} description={m.access.requestLead}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = { spaceId, startsAt: new Date(String(fd.get('startsAt'))).toISOString(), endsAt: new Date(String(fd.get('endsAt'))).toISOString(), reason: String(fd.get('reason')) };
            if (await run(() => api('/access/access-requests', { method: 'POST', body }))) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <div className={ui.formRow}>
            <Field label={m.access.starts} htmlFor="ar-s"><Input id="ar-s" name="startsAt" type="datetime-local" required defaultValue={local(now)} /></Field>
            <Field label={m.access.ends} htmlFor="ar-e"><Input id="ar-e" name="endsAt" type="datetime-local" required defaultValue={local(new Date(now.getTime() + 7 * 86400_000))} /></Field>
          </div>
          <Field label={m.shared.reason} htmlFor="ar-r"><Textarea id="ar-r" name="reason" required minLength={10} maxLength={1000} rows={3} /></Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.access.submit}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
