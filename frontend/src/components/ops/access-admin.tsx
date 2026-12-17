'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ROLES, type Role } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { pick } from '@/lib/pick';
import { Button, Field, Input, Notice, Select, Textarea, ui } from '@/components/ui';
import { ConfirmButton } from '@/components/ui/confirm';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';
import { hhmm } from './bits';

const DAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const;
const LAB_ROLES: Role[] = ROLES.filter((r) => r !== 'administrator' && r !== 'it_administrator');

type Policy = { restricted: boolean; allowedRoles: Role[]; departmentIds: string[]; days: string[]; openMin: number; closeMin: number; notes: string | null };

export function PolicyEdit({ lab, policy, departments }: { lab: { id: string; name: string }; policy: Policy | null; departments: { id: string; code: string; name: string; nameAr: string | null }[] }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  const p = policy ?? { restricted: true, allowedRoles: ['instructor'] as Role[], departmentIds: [], days: ['sun', 'mon', 'tue', 'wed', 'thu'], openMin: 480, closeMin: 1080, notes: null };
  return (
    <>
      <Button size="small" onClick={() => { setFlash(null); setOpen(true); }}>{m.access.manage.edit}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={`${m.access.manage.edit}: ${lab.name}`}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = {
              restricted: fd.get('restricted') === 'on',
              allowedRoles: fd.getAll('roles').map(String),
              departmentIds: fd.getAll('departments').map(String),
              days: fd.getAll('days').map(String),
              openTime: String(fd.get('open')),
              closeTime: String(fd.get('close')),
              notes: String(fd.get('notes') || '') || null,
            };
            if (await run(() => api(`/access/policies/${lab.id}`, { method: 'PUT', body }))) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <label className={ui.checkbox}><input type="checkbox" name="restricted" defaultChecked={p.restricted} /> {m.access.manage.restricted}</label>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className={ui.label}>{m.access.manage.roles}</legend>
            <div className={ui.formRow} style={{ flexWrap: 'wrap' }}>
              {LAB_ROLES.map((r) => <label key={r} className={ui.checkbox}><input type="checkbox" name="roles" value={r} defaultChecked={p.allowedRoles.includes(r)} /> {m.roles[r]}</label>)}
            </div>
          </fieldset>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className={ui.label}>{m.access.manage.departments}</legend>
            <div className={ui.formRow} style={{ flexWrap: 'wrap' }}>
              {departments.map((d) => <label key={d.id} className={ui.checkbox}><input type="checkbox" name="departments" value={d.id} defaultChecked={p.departmentIds.includes(d.id)} /> {d.code} · {pick(locale, d.name, d.nameAr)}</label>)}
            </div>
          </fieldset>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className={ui.label}>{m.access.manage.days}</legend>
            <div className={ui.formRow} style={{ flexWrap: 'wrap' }}>
              {DAYS.map((d) => <label key={d} className={ui.checkbox}><input type="checkbox" name="days" value={d} defaultChecked={p.days.includes(d)} /> {m.daysShort[d]}</label>)}
            </div>
          </fieldset>
          <div className={ui.formRow}>
            <Field label={m.access.manage.open_} htmlFor="pe-open"><Input id="pe-open" name="open" type="time" required defaultValue={hhmm(p.openMin)} /></Field>
            <Field label={m.access.manage.close} htmlFor="pe-close"><Input id="pe-close" name="close" type="time" required defaultValue={hhmm(p.closeMin)} /></Field>
          </div>
          <Field label={m.access.manage.notes} htmlFor="pe-notes" optional={m.shared.optional}><Input id="pe-notes" name="notes" maxLength={500} defaultValue={p.notes ?? ''} /></Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.shared.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function GrantCreate({ people, labs }: { people: { id: string; name: string }[]; labs: { id: string; name: string }[] }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'temporary' | 'permanent'>('temporary');
  const { busy, flash, setFlash, run } = useSubmit();
  return (
    <>
      <Button size="small" variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>{m.access.manage.newGrant}</Button>
      <Dialog open={open} onOpenChange={setOpen} title={m.access.manage.newGrant}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const end = String(fd.get('endsAt') || '');
            const body = { userId: String(fd.get('userId')), spaceId: String(fd.get('spaceId')), kind, endsAt: end ? new Date(end).toISOString() : null, reason: String(fd.get('reason')) };
            if (await run(() => api('/access/grants', { method: 'POST', body }))) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <Field label={m.access.manage.person} htmlFor="g-user"><Select id="g-user" name="userId" required>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label={m.shared.lab} htmlFor="g-lab"><Select id="g-lab" name="spaceId" required>{labs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
          <div className={ui.formRow}>
            <Field label={m.access.manage.kind} htmlFor="g-kind">
              <Select id="g-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="temporary">{m.access.temporary}</option>
                <option value="permanent">{m.access.permanent}</option>
              </Select>
            </Field>
            <Field label={m.access.ends} htmlFor="g-end" optional={kind === 'permanent' ? m.shared.optional : undefined}><Input id="g-end" name="endsAt" type="datetime-local" required={kind === 'temporary'} /></Field>
          </div>
          <Field label={m.shared.reason} htmlFor="g-reason"><Textarea id="g-reason" name="reason" required minLength={5} maxLength={500} rows={2} /></Field>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.shared.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function GrantRevoke({ id }: { id: string }) {
  const { m } = useI18n();
  const router = useRouter();
  return <ConfirmButton size="small" label={m.access.manage.revoke} title={m.access.manage.revoke} body={m.access.manage.revokeBody} onConfirm={() => api(`/access/grants/${id}`, { method: 'DELETE' }).then(() => router.refresh())} />;
}

export function ReviewAccessRequest({ id }: { id: string }) {
  const { m } = useI18n();
  const router = useRouter();
  const [note, setNote] = useState('');
  const { busy, flash, run } = useSubmit();
  const decide = async (approve: boolean) => {
    if ((await run(() => api(`/access/access-requests/${id}/review`, { method: 'POST', body: { approve, note: note || null } }))) !== undefined) router.refresh();
  };
  return (
    <div className={ui.formRow} style={{ alignItems: 'end', marginBlockStart: '0.5rem' }}>
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <Field label={m.access.manage.rejectNote} htmlFor={`rv-${id}`} optional={m.shared.optional}><Input id={`rv-${id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
      <Button size="small" variant="primary" busy={busy} onClick={() => decide(true)}>{m.access.manage.approve}</Button>
      <Button size="small" variant="danger" busy={busy} onClick={() => decide(false)}>{m.access.manage.reject}</Button>
    </div>
  );
}
