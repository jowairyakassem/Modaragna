'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ROLES, type Role } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { ConfirmButton } from '@/components/ui/confirm';
import { useSubmit } from '@/components/ui/use-submit';

export type EditableUser = {
  id: string;
  email: string;
  fullName: string;
  fullNameAr: string | null;
  role: Role;
  studentNumber: string | null;
  active: boolean;
  lockedUntil: string | null;
  departmentId?: string | null;
};

export type DepartmentOption = { id: string; code: string; name: string; nameAr: string | null };

/* Administrators edit accounts. IT administrators get support actions only (unlock, reset link);
   the service refuses their edits anyway, so hiding the form is convenience, not the control. */
export function UserEdit({ user, isSelf, canManage, departments }: { user: EditableUser; isSelf: boolean; canManage: boolean; departments: DepartmentOption[] }) {
  const { m, f, locale } = useI18n();
  const router = useRouter();
  const [role, setRole] = useState<Role>(user.role);
  const save = useSubmit();
  const side = useSubmit();
  const locked = user.lockedUntil && new Date(user.lockedUntil) > new Date();
  return (
    <div className={ui.formGrid}>
      {isSelf ? <Notice tone="info">{m.users.you}</Notice> : null}
      {locked ? (
        <Notice tone="warn">
          {fill(m.users.lockedUntil, { time: f.dateTime(user.lockedUntil!) })}
        </Notice>
      ) : null}
      {!canManage ? <Notice tone="info">{m.userOps.supportOnly}</Notice> : null}
      {canManage ? <form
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
            departmentId: String(fd.get('departmentId') || '') || null,
          };
          const ok = await save.run(() => api(`/users/users/${user.id}`, { method: 'PATCH', body }), m.users.saved);
          if (ok) router.refresh();
        }}
      >
        {save.flash ? <Notice tone={save.flash.tone} live>{save.flash.text}</Notice> : null}
        <div className={ui.formRow}>
          <Field label={m.users.fullName} htmlFor="e-name">
            <Input id="e-name" name="fullName" defaultValue={user.fullName} required minLength={2} maxLength={120} />
          </Field>
          <Field label={m.users.fullNameAr} htmlFor="e-name-ar" optional={m.users.optional}>
            <Input id="e-name-ar" name="fullNameAr" defaultValue={user.fullNameAr ?? ''} dir="rtl" maxLength={120} />
          </Field>
        </div>
        <Field label={m.users.email} htmlFor="e-email">
          <Input id="e-email" name="email" type="email" defaultValue={user.email} required dir="ltr" />
        </Field>
        <div className={ui.formRow}>
          <Field label={m.users.role} htmlFor="e-role" hint={role !== user.role ? m.users.roleNote : undefined}>
            <Select id="e-role" value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={isSelf}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{m.roles[r]}</option>
              ))}
            </Select>
          </Field>
          {role === 'student' ? (
            <Field label={m.users.studentNumber} htmlFor="e-sn">
              <Input id="e-sn" name="studentNumber" defaultValue={user.studentNumber ?? ''} required maxLength={32} dir="ltr" />
            </Field>
          ) : null}
        </div>
        <Field label={m.userOps.department} htmlFor="e-dept">
          <Select id="e-dept" name="departmentId" defaultValue={user.departmentId ?? ''}>
            <option value="">{m.userOps.noDepartment}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.code} · {locale === 'ar' && d.nameAr ? d.nameAr : d.name}</option>
            ))}
          </Select>
        </Field>
        <div>
          <Button type="submit" variant="primary" busy={save.busy}>{m.users.save}</Button>
        </div>
      </form> : null}
      <hr style={{ border: 0, borderBlockStart: '1px solid var(--line)', margin: '0.5rem 0' }} />
      {side.flash ? <Notice tone={side.flash.tone} live>{side.flash.text}</Notice> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        {locked ? (
          <Button
            busy={side.busy}
            onClick={async () => {
              if (await side.run(() => api(`/users/users/${user.id}/unlock`, { method: 'POST' }))) router.refresh();
            }}
          >
            {m.users.unlock}
          </Button>
        ) : null}
        {user.active ? (
          <Button
            busy={side.busy}
            onClick={() => side.run(() => api('/users/auth/password-reset', { method: 'POST', body: { email: user.email } }), m.users.linkSent)}
          >
            {m.users.sendLink}
          </Button>
        ) : null}
        {canManage && !isSelf && user.active ? (
          <ConfirmButton
            label={m.users.deactivate}
            title={m.users.deactivateTitle}
            body={fill(m.users.deactivateBody, { name: user.fullName })}
            onConfirm={async () => {
              await api(`/users/users/${user.id}`, { method: 'PATCH', body: { active: false } });
              router.refresh();
            }}
          />
        ) : null}
        {canManage && !user.active ? (
          <Button
            variant="primary"
            busy={side.busy}
            onClick={async () => {
              if (await side.run(() => api(`/users/users/${user.id}`, { method: 'PATCH', body: { active: true } }))) router.refresh();
            }}
          >
            {m.users.reactivate}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
