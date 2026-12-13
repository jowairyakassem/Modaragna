'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { ConfirmButton } from '@/components/ui/confirm';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

type Space = { id: string; name: string; nameAr: string | null; kind: 'classroom' | 'laboratory' | 'shared_area'; buildingCode: string };

export function RegisterCamera({ spaces }: { spaces: Space[] }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [spaceId, setSpaceId] = useState(spaces[0]?.id ?? '');
  const { busy, flash, setFlash, run } = useSubmit();
  const space = spaces.find((x) => x.id === spaceId);
  // The purpose follows from the space: counting is only allowed in shared areas (FR 4.7).
  const purpose = space?.kind === 'shared_area' ? 'occupancy' : 'attendance';
  return (
    <>
      <Button variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>
        <Plus size={16} aria-hidden />
        {m.cameras.add}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.cameras.addTitle} description={m.cameras.purposeHint}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = { spaceId, label: String(fd.get('label')), purpose, streamUrl: String(fd.get('streamUrl') || '') || null };
            const ok = await run(() => api('/campus/cameras', { method: 'POST', body }));
            if (ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Field label={m.cameras.space} htmlFor="c-space">
            <Select id="c-space" value={spaceId} onChange={(e) => setSpaceId(e.target.value)} required>
              {spaces.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.buildingCode} · {pick(locale, x.name, x.nameAr)} ({m.campusAdmin[`kind_${x.kind}`]})
                </option>
              ))}
            </Select>
          </Field>
          <div className={ui.formRow}>
            <Field label={m.cameras.label} htmlFor="c-label">
              <Input id="c-label" name="label" required maxLength={60} dir="ltr" />
            </Field>
            <Field label={m.cameras.purpose} htmlFor="c-purpose">
              <Input id="c-purpose" value={m.cameras[`purpose_${purpose}`]} readOnly aria-readonly />
            </Field>
          </div>
          <Field label={m.cameras.streamUrl} htmlFor="c-url" optional={m.users.optional}>
            <Input id="c-url" name="streamUrl" maxLength={300} dir="ltr" placeholder="rtsp://" />
          </Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.cameras.add}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function CameraActions({ camera, simOnline }: { camera: { id: string; label: string; active: boolean }; simOnline: boolean | null }) {
  const { m } = useI18n();
  const router = useRouter();
  const { busy, flash, run } = useSubmit();
  const act = async (fn: () => Promise<unknown>) => {
    if ((await run(async () => { await fn(); return true; })) === true) router.refresh();
  };
  return (
    <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'flex-end', flexWrap: 'wrap', alignItems: 'center' }}>
      {flash?.tone === 'bad' ? <span className={ui.fieldError} role="alert">{flash.text}</span> : null}
      {simOnline !== null ? (
        <label className={ui.checkbox} style={{ marginInlineEnd: '0.5rem' }}>
          <input
            type="checkbox"
            role="switch"
            checked={simOnline}
            disabled={busy}
            onChange={(e) => act(() => api(`/externals/sim/cameras/${camera.id}`, { method: 'POST', body: { online: e.target.checked } }))}
          />
          {m.cameras.simToggle}
        </label>
      ) : null}
      <Button size="small" variant="ghost" busy={busy} onClick={() => act(() => api(`/campus/cameras/${camera.id}`, { method: 'PATCH', body: { active: !camera.active } }))}>
        {camera.active ? m.cameras.disable : m.cameras.enable}
      </Button>
      <ConfirmButton
        size="small"
        variant="ghost"
        label={m.cameras.remove}
        title={fill(m.cameras.removeTitle, { name: camera.label })}
        body={m.cameras.removeBody}
        onConfirm={async () => {
          await api(`/campus/cameras/${camera.id}`, { method: 'DELETE' });
          router.refresh();
        }}
      />
    </div>
  );
}
