'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { ConfirmButton } from '@/components/ui/confirm';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

export function DepartmentCreate() {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>{m.dept.add}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.dept.add}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = { code: String(fd.get('code')), name: String(fd.get('name')), nameAr: String(fd.get('nameAr') || '') || null };
            if (await run(() => api('/campus/departments', { method: 'POST', body }))) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Field label={m.dept.code} htmlFor="dp-code"><Input id="dp-code" name="code" required minLength={2} maxLength={12} pattern="[A-Za-z0-9_\-]+" dir="ltr" /></Field>
          <Field label={m.dept.name} htmlFor="dp-name"><Input id="dp-name" name="name" required minLength={2} maxLength={120} /></Field>
          <Field label={m.dept.nameAr} htmlFor="dp-name-ar" optional={m.shared.optional}><Input id="dp-name-ar" name="nameAr" maxLength={120} dir="rtl" /></Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.shared.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function DepartmentDelete({ id }: { id: string }) {
  const { m } = useI18n();
  const router = useRouter();
  return <ConfirmButton size="small" label={m.dept.remove} title={m.dept.remove} body={m.dept.removeBody} onConfirm={() => api(`/campus/departments/${id}`, { method: 'DELETE' }).then(() => router.refresh())} />;
}

export function BuildingDepartment({ buildingId, value, options }: { buildingId: string; value: string | null; options: { id: string; label: string }[] }) {
  const { m } = useI18n();
  const router = useRouter();
  const { busy, flash, run } = useSubmit();
  return (
    <span>
      <Select
        aria-label={m.shared.department}
        defaultValue={value ?? ''}
        disabled={busy}
        onChange={async (e) => {
          if ((await run(() => api(`/campus/buildings/${buildingId}/department`, { method: 'PUT', body: { departmentId: e.target.value || null } }))) !== undefined) router.refresh();
        }}
      >
        <option value="">{m.dept.noDepartment}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </Select>
      {flash?.tone === 'bad' ? <Notice tone="bad">{flash.text}</Notice> : null}
    </span>
  );
}
