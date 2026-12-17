'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { EQUIPMENT, REQUEST_KINDS, REQUEST_PURPOSES } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { pick } from '@/lib/pick';
import type { Space } from '@/lib/ops-types';
import { Button, Field, Input, Notice, Panel, Select, Textarea, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';
import { hhmm } from './bits';
import p from '@/app/(app)/pages.module.css';

type Session = { id: string; weekday: string; startMin: number; endMin: number; roomId: string; room: { name: string; buildingCode: string } | null };

/** datetime-local values are read in the browser's time zone and sent with an offset. */
const toIso = (v: string) => new Date(v).toISOString();

export function RequestForm({ rooms, buildings, sessions, canTerm, canLab }: {
  rooms: Space[];
  buildings: { id: string; code: string; name: string; nameAr: string | null }[];
  sessions: Session[];
  canTerm: boolean;
  canLab: boolean;
}) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const { busy, flash, run } = useSubmit();
  const [kind, setKind] = useState<(typeof REQUEST_KINDS)[number]>('larger_room');
  const [roomType, setRoomType] = useState<'classroom' | 'laboratory' | 'any'>('classroom');
  const [scope, setScope] = useState<'once' | 'term'>('once');
  const [sessionId, setSessionId] = useState('');
  const [requirements, setRequirements] = useState<string[]>([]);
  const kinds = REQUEST_KINDS.filter((k) => canLab || k !== 'laboratory');
  const effectiveType = kind === 'laboratory' ? 'laboratory' : roomType;
  const choosable = useMemo(() => rooms.filter((r) => effectiveType === 'any' || r.kind === effectiveType), [rooms, effectiveType]);
  const label = (r: Space) => `${r.buildingCode} ${pick(locale, r.name, r.nameAr)} · ${r.capacity}${r.status !== 'available' ? ` · ${m.shared.roomStatus[r.status as 'available']}` : ''}`;

  return (
    <Panel>
      <form
        className={ui.formGrid}
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const str = (k: string) => String(fd.get(k) ?? '').trim();
          const body = {
            kind,
            purpose: str('purpose'),
            roomType: effectiveType,
            scope,
            sessionId: sessionId || null,
            currentSpaceId: sessionId ? null : str('currentSpaceId') || null,
            requestedSpaceId: str('requestedSpaceId') || null,
            preferredBuildingId: str('preferredBuildingId') || null,
            students: Number(str('students')),
            expectedCapacity: Number(str('expectedCapacity') || str('students')),
            startsAt: toIso(str('startsAt')),
            endsAt: toIso(str('endsAt')),
            emergency: fd.get('emergency') === 'on',
            reason: str('reason'),
            requirements,
            notes: str('notes') || null,
          };
          const r = await run(() => api<{ request: { id: string } }>('/allocation/requests', { method: 'POST', body }));
          if (r) router.push(`/requests/${r.request.id}?created=1`);
        }}
      >
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        <section className={p.formSection}>
          <div className={p.formSectionHead}><h3>{m.req.form.secWhat}</h3><p>{m.req.form.secWhatLead}</p></div>
        <div className={ui.formRow}>
          <Field label={m.req.form.kind} htmlFor="rq-kind">
            <Select id="rq-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              {kinds.map((k) => <option key={k} value={k}>{m.req.kinds[k]}</option>)}
            </Select>
          </Field>
          <Field label={m.req.form.purpose} htmlFor="rq-purpose">
            <Select id="rq-purpose" name="purpose" defaultValue="lecture">
              {REQUEST_PURPOSES.map((p) => <option key={p} value={p}>{m.req.purposes[p]}</option>)}
            </Select>
          </Field>
          <Field label={m.req.form.roomType} htmlFor="rq-type">
            <Select id="rq-type" value={effectiveType} disabled={kind === 'laboratory'} onChange={(e) => setRoomType(e.target.value as typeof roomType)}>
              <option value="classroom">{m.shared.roomTypes.classroom}</option>
              {canLab ? <option value="laboratory">{m.shared.roomTypes.laboratory}</option> : null}
              <option value="any">{m.shared.roomTypes.any}</option>
            </Select>
          </Field>
        </div>
        <div className={ui.formRow}>
          <Field label={m.req.form.session} htmlFor="rq-session">
            <Select id="rq-session" value={sessionId} onChange={(e) => { setSessionId(e.target.value); if (!e.target.value) setScope('once'); }}>
              <option value="">{m.req.form.noSession}</option>
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>{m.days[x.weekday as keyof typeof m.days]} {hhmm(x.startMin)}–{hhmm(x.endMin)} · {x.room ? `${x.room.buildingCode} ${x.room.name}` : ''}</option>
              ))}
            </Select>
          </Field>
          {sessionId && canTerm ? (
            <Field label={m.req.form.scope} htmlFor="rq-scope">
              <Select id="rq-scope" value={scope} onChange={(e) => setScope(e.target.value as 'once' | 'term')}>
                <option value="once">{m.req.form.scopeOnce}</option>
                <option value="term">{m.req.form.scopeTerm}</option>
              </Select>
            </Field>
          ) : null}
          {!sessionId ? (
            <Field label={m.req.form.currentRoom} htmlFor="rq-current" optional={m.shared.optional}>
              <Select id="rq-current" name="currentSpaceId" defaultValue="">
                <option value="">{m.shared.none}</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{label(r)}</option>)}
              </Select>
            </Field>
          ) : null}
        </div>
        </section>
        <section className={p.formSection}>
          <div className={p.formSectionHead}><h3>{m.req.form.secWhere}</h3><p>{m.req.form.secWhereLead}</p></div>
        <div className={ui.formRow}>
          <Field label={m.req.form.requestedRoom} htmlFor="rq-room" optional={kind === 'specific_room' ? undefined : m.shared.optional}>
            <Select id="rq-room" name="requestedSpaceId" defaultValue="" required={kind === 'specific_room'}>
              <option value="">{m.req.form.anyRoom}</option>
              {choosable.map((r) => <option key={r.id} value={r.id} disabled={r.status !== 'available'}>{label(r)}</option>)}
            </Select>
          </Field>
          <Field label={m.req.form.building} htmlFor="rq-building" optional={m.shared.optional}>
            <Select id="rq-building" name="preferredBuildingId" defaultValue="">
              <option value="">{m.req.form.anyBuilding}</option>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.code} · {pick(locale, b.name, b.nameAr)}</option>)}
            </Select>
          </Field>
        </div>
        </section>
        <section className={p.formSection}>
          <div className={p.formSectionHead}><h3>{m.req.form.secWhen}</h3></div>
        <div className={ui.formRow}>
          <Field label={m.req.form.students} htmlFor="rq-students">
            <Input id="rq-students" name="students" type="number" min={1} max={5000} required />
          </Field>
          <Field label={m.req.form.expected} htmlFor="rq-expected" optional={m.shared.optional}>
            <Input id="rq-expected" name="expectedCapacity" type="number" min={1} max={5000} />
          </Field>
          <Field label={m.req.form.starts} htmlFor="rq-start">
            <Input id="rq-start" name="startsAt" type="datetime-local" required />
          </Field>
          <Field label={m.req.form.ends} htmlFor="rq-end">
            <Input id="rq-end" name="endsAt" type="datetime-local" required />
          </Field>
        </div>
        </section>
        <section className={p.formSection}>
          <div className={p.formSectionHead}><h3 id="rq-equip">{m.req.form.secEquip}</h3><p>{m.req.form.secEquipLead}</p></div>
          <div className={p.toggles} role="group" aria-labelledby="rq-equip">
            {EQUIPMENT.map((e) => (
              <label key={e} className={p.toggle}>
                <input type="checkbox" checked={requirements.includes(e)} onChange={(ev) => setRequirements((v) => (ev.target.checked ? [...v, e] : v.filter((x) => x !== e)))} />
                <span className={p.toggleMark} aria-hidden>{requirements.includes(e) ? '✓' : ''}</span>
                {m.shared.equipment[e]}
              </label>
            ))}
          </div>
        </section>
        <section className={p.formSection}>
          <div className={p.formSectionHead}><h3>{m.req.form.secWhy}</h3><p>{m.req.form.secWhyLead}</p></div>

        <Field label={m.req.form.reason} htmlFor="rq-reason" hint={m.req.form.reasonHint}>
          <Textarea id="rq-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
        </Field>
        <Field label={m.req.form.notes} htmlFor="rq-notes" optional={m.shared.optional}>
          <Textarea id="rq-notes" name="notes" maxLength={1000} rows={2} />
        </Field>
        <div style={{ padding: '0.75rem 1rem', border: '1px solid var(--warn-line)', background: 'var(--warn-bg)', borderRadius: 'var(--radius)' }}>
          <label className={ui.checkbox} style={{ fontWeight: 500 }}><input type="checkbox" name="emergency" /> {m.req.form.emergency}</label>
          <p className={ui.hint} style={{ marginBlockStart: '0.25rem' }}>{m.req.form.emergencyHint}</p>
        </div>
        </section>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingBlockStart: '1rem', borderBlockStart: '1px solid var(--line)' }}>
          <Button type="submit" variant="primary" busy={busy}>{m.req.form.submit}</Button>
        </div>
      </form>
    </Panel>
  );
}
