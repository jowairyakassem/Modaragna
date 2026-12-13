'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ROLES, type Role } from '@modaragna/contracts';
import { UserPlus } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

export function UserCreate() {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>('student');
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>
        <UserPlus size={16} aria-hidden />
        {m.users.add}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.users.addTitle} description={m.users.addLead}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = {
              email: String(fd.get('email')),
              fullName: String(fd.get('fullName')),
              fullNameAr: String(fd.get('fullNameAr') || '') || null,
              role,
              studentNumber: role === 'student' ? String(fd.get('studentNumber') || '') || null : null,
            };
            const r = await run(() => api<{ user: { id: string } }>('/users/users', { method: 'POST', body }));
            if (r) {
              setOpen(false);
              router.push(`/users/${r.user.id}?created=1`);
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Field label={m.users.fullName} htmlFor="u-name">
            <Input id="u-name" name="fullName" required minLength={2} maxLength={120} autoComplete="off" />
          </Field>
          <Field label={m.users.fullNameAr} htmlFor="u-name-ar" optional={m.users.optional}>
            <Input id="u-name-ar" name="fullNameAr" dir="rtl" maxLength={120} autoComplete="off" />
          </Field>
          <Field label={m.users.email} htmlFor="u-email">
            <Input id="u-email" name="email" type="email" required maxLength={254} autoComplete="off" dir="ltr" />
          </Field>
          <div className={ui.formRow}>
            <Field label={m.users.role} htmlFor="u-role">
              <Select id="u-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>{m.roles[r]}</option>
                ))}
              </Select>
            </Field>
            {role === 'student' ? (
              <Field label={m.users.studentNumber} htmlFor="u-sn">
                <Input id="u-sn" name="studentNumber" required maxLength={32} dir="ltr" />
              </Field>
            ) : null}
          </div>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.users.create}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

