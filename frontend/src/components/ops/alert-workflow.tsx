'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Notice, Panel, Textarea, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';

/** IT's investigation steps. Closing needs a written note; the service enforces it too. */
export function AlertWorkflow({ id, status }: { id: string; status: string }) {
  const { m } = useI18n();
  const router = useRouter();
  const [note, setNote] = useState('');
  const { busy, flash, run } = useSubmit();
  const update = async (next?: string) => {
    const body = { ...(next ? { status: next } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    if ((await run(() => api(`/access/alerts/${id}`, { method: 'PATCH', body }))) !== undefined) {
      setNote('');
      router.refresh();
    }
  };
  const closed = status === 'resolved' || status === 'dismissed';
  return (
    <Panel>
      <div className={ui.formGrid}>
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        <Field label={m.alerts.noteLabel} htmlFor="aw-note" hint={m.alerts.noteHint}>
          <Textarea id="aw-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} />
        </Field>
        <div className={ui.formRow} style={{ flexWrap: 'wrap' }}>
          {status === 'new' ? <Button busy={busy} onClick={() => update('acknowledged')}>{m.alerts.acknowledge}</Button> : null}
          {status === 'new' || status === 'acknowledged' ? <Button busy={busy} onClick={() => update('investigating')}>{m.alerts.investigate}</Button> : null}
          {!closed ? <Button variant="primary" busy={busy} disabled={!note.trim()} onClick={() => update('resolved')}>{m.alerts.resolve}</Button> : null}
          {!closed ? <Button variant="ghost" busy={busy} disabled={!note.trim()} onClick={() => update('dismissed')}>{m.alerts.dismiss}</Button> : null}
          {closed ? <Button busy={busy} onClick={() => update('investigating')}>{m.alerts.reopen}</Button> : null}
          <Button variant="ghost" busy={busy} disabled={!note.trim()} onClick={() => update()}>{m.alerts.addNote}</Button>
        </div>
      </div>
    </Panel>
  );
}
