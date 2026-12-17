'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MAINTENANCE_CATEGORIES, SEVERITIES } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, Select, Textarea, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

export function MaintenanceReport({ rooms, canBlock }: { rooms: { id: string; name: string }[]; canBlock: boolean }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>{m.maint.report}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.maint.report}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = {
              spaceId: String(fd.get('spaceId')), category: String(fd.get('category')), severity: String(fd.get('severity')),
              title: String(fd.get('title')), description: String(fd.get('description') || '') || null, makesUnavailable: fd.get('block') === 'on',
            };
            if (await run(() => api('/campus/maintenance', { method: 'POST', body }))) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Field label={m.shared.room} htmlFor="mr-room"><Select id="mr-room" name="spaceId" required>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
          <div className={ui.formRow}>
            <Field label={m.maint.category} htmlFor="mr-cat"><Select id="mr-cat" name="category">{MAINTENANCE_CATEGORIES.map((c) => <option key={c} value={c}>{m.maint.categories[c]}</option>)}</Select></Field>
            <Field label={m.maint.severity} htmlFor="mr-sev"><Select id="mr-sev" name="severity" defaultValue="medium">{SEVERITIES.map((c) => <option key={c} value={c}>{m.shared.severities[c]}</option>)}</Select></Field>
          </div>
          <Field label={m.maint.titleLabel} htmlFor="mr-title"><Input id="mr-title" name="title" required minLength={3} maxLength={120} /></Field>
          <Field label={m.maint.description} htmlFor="mr-desc" optional={m.shared.optional}><Textarea id="mr-desc" name="description" maxLength={2000} rows={3} /></Field>
          {canBlock ? <label className={ui.checkbox}><input type="checkbox" name="block" /> {m.maint.makesUnavailable}</label> : null}
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.maint.report}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function MaintenanceUpdate({ id, status }: { id: string; status: string }) {
  const { m } = useI18n();
  const router = useRouter();
  const [resolution, setResolution] = useState('');
  const { busy, flash, run } = useSubmit();
  const go = async (next: string) => {
    if ((await run(() => api(`/campus/maintenance/${id}`, { method: 'PATCH', body: { status: next, ...(resolution.trim() ? { resolution: resolution.trim() } : {}) } }))) !== undefined) router.refresh();
  };
  return (
    <div className={ui.formRow} style={{ alignItems: 'end', marginBlockStart: '0.5rem', flexWrap: 'wrap' }}>
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <Field label={m.maint.resolution} htmlFor={`mu-${id}`} hint={m.maint.resolutionHint}><Input id={`mu-${id}`} value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={2000} /></Field>
      {status === 'open' ? <Button size="small" busy={busy} onClick={() => go('in_progress')}>{m.maint.start}</Button> : null}
      <Button size="small" variant="primary" busy={busy} disabled={!resolution.trim()} onClick={() => go('resolved')}>{m.maint.resolve}</Button>
      <Button size="small" variant="ghost" busy={busy} onClick={() => go('cancelled')}>{m.maint.cancelTicket}</Button>
    </div>
  );
}
