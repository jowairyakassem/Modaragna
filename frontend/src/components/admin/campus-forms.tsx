'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SHARED_AREA_TYPES, SPACE_KINDS } from '@modaragna/contracts';
import { Pencil, Plus } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api, ApiError } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, Select, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';

export type BuildingRow = { id: string; code: string; name: string; nameAr: string | null; latitude: number; longitude: number; planX: number; planY: number; planW: number; planH: number };
export type SpaceRow = { id: string; buildingId: string; name: string; nameAr: string | null; kind: (typeof SPACE_KINDS)[number]; areaType: (typeof SHARED_AREA_TYPES)[number] | null; floor: number; capacity: number; cameraCount: number };

const num = (fd: FormData, k: string) => Number(fd.get(k));

export function BuildingDialog({ building }: { building?: BuildingRow }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, flash, setFlash, run } = useSubmit();
  const b = building;
  return (
    <>
      {b ? (
        <Button size="small" onClick={() => { setFlash(null); setOpen(true); }}>
          <Pencil size={14} aria-hidden />
          {m.common.edit}
        </Button>
      ) : (
        <Button variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>
          <Plus size={16} aria-hidden />
          {m.campusAdmin.addBuilding}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title={b ? m.campusAdmin.editBuilding : m.campusAdmin.addBuilding}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = {
              code: String(fd.get('code')),
              name: String(fd.get('name')),
              nameAr: String(fd.get('nameAr') || '') || null,
              latitude: num(fd, 'latitude'),
              longitude: num(fd, 'longitude'),
              planX: num(fd, 'planX'),
              planY: num(fd, 'planY'),
              planW: num(fd, 'planW'),
              planH: num(fd, 'planH'),
            };
            const r = await run(() =>
              b
                ? api<{ building: BuildingRow }>(`/campus/buildings/${b.id}`, { method: 'PATCH', body })
                : api<{ building: BuildingRow }>('/campus/buildings', { method: 'POST', body }),
            );
            if (r) {
              setOpen(false);
              router.push(`/campus?building=${r.building.id}`);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <div className={ui.formRow}>
            <Field label={m.campusAdmin.code} htmlFor="b-code">
              <Input id="b-code" name="code" defaultValue={b?.code} required maxLength={12} dir="ltr" />
            </Field>
            <Field label={m.campusAdmin.name} htmlFor="b-name">
              <Input id="b-name" name="name" defaultValue={b?.name} required maxLength={80} />
            </Field>
          </div>
          <Field label={m.campusAdmin.nameAr} htmlFor="b-name-ar" optional={m.users.optional}>
            <Input id="b-name-ar" name="nameAr" defaultValue={b?.nameAr ?? ''} dir="rtl" maxLength={80} />
          </Field>
          <div className={ui.formRow}>
            <Field label={m.campusAdmin.latitude} htmlFor="b-lat">
              <Input id="b-lat" name="latitude" type="number" step="0.0001" min={-90} max={90} defaultValue={b?.latitude ?? 30.025} required dir="ltr" />
            </Field>
            <Field label={m.campusAdmin.longitude} htmlFor="b-lng">
              <Input id="b-lng" name="longitude" type="number" step="0.0001" min={-180} max={180} defaultValue={b?.longitude ?? 31.212} required dir="ltr" />
            </Field>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className={ui.label}>{m.campusAdmin.plan}</legend>
            <p className={ui.hint} style={{ marginBlockEnd: '0.5rem' }}>{m.campusAdmin.planHint}</p>
            <div className={ui.formRow} style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              <Field label={m.campusAdmin.planX} htmlFor="b-x"><Input id="b-x" name="planX" type="number" min={0} max={1000} defaultValue={b?.planX ?? 100} required /></Field>
              <Field label={m.campusAdmin.planY} htmlFor="b-y"><Input id="b-y" name="planY" type="number" min={0} max={1000} defaultValue={b?.planY ?? 100} required /></Field>
              <Field label={m.campusAdmin.planW} htmlFor="b-w"><Input id="b-w" name="planW" type="number" min={10} max={400} defaultValue={b?.planW ?? 120} required /></Field>
              <Field label={m.campusAdmin.planH} htmlFor="b-h"><Input id="b-h" name="planH" type="number" min={10} max={400} defaultValue={b?.planH ?? 100} required /></Field>
            </div>
          </fieldset>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.common.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

export function SpaceDialog({ buildingId, space }: { buildingId: string; space?: SpaceRow }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<SpaceRow['kind']>(space?.kind ?? 'classroom');
  const { busy, flash, setFlash, run } = useSubmit();
  const sp = space;
  return (
    <>
      {sp ? (
        <Button size="small" variant="ghost" onClick={() => { setKind(sp.kind); setFlash(null); setOpen(true); }} aria-label={`${m.common.edit} ${sp.name}`}>
          <Pencil size={14} aria-hidden />
          {m.common.edit}
        </Button>
      ) : (
        <Button size="small" variant="primary" onClick={() => { setFlash(null); setOpen(true); }}>
          <Plus size={14} aria-hidden />
          {m.campusAdmin.addSpace}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title={sp ? m.campusAdmin.editSpace : m.campusAdmin.addSpace}>
        <form
          className={ui.formGrid}
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const body = {
              buildingId,
              name: String(fd.get('name')),
              nameAr: String(fd.get('nameAr') || '') || null,
              kind,
              areaType: kind === 'shared_area' ? String(fd.get('areaType')) : null,
              floor: num(fd, 'floor'),
              capacity: num(fd, 'capacity'),
            };
            const ok = await run(() =>
              sp ? api(`/campus/spaces/${sp.id}`, { method: 'PATCH', body }) : api('/campus/spaces', { method: 'POST', body }),
            );
            if (ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
          <div className={ui.formRow}>
            <Field label={m.campusAdmin.name} htmlFor="s-name">
              <Input id="s-name" name="name" defaultValue={sp?.name} required maxLength={80} />
            </Field>
            <Field label={m.campusAdmin.nameAr} htmlFor="s-name-ar" optional={m.users.optional}>
              <Input id="s-name-ar" name="nameAr" defaultValue={sp?.nameAr ?? ''} dir="rtl" maxLength={80} />
            </Field>
          </div>
          <div className={ui.formRow}>
            <Field label={m.campusAdmin.kind} htmlFor="s-kind">
              <Select id="s-kind" value={kind} onChange={(e) => setKind(e.target.value as SpaceRow['kind'])}>
                {SPACE_KINDS.map((k) => (
                  <option key={k} value={k}>{m.campusAdmin[`kind_${k}`]}</option>
                ))}
              </Select>
            </Field>
            {kind === 'shared_area' ? (
              <Field label={m.campusAdmin.areaType} htmlFor="s-area">
                <Select id="s-area" name="areaType" defaultValue={sp?.areaType ?? 'lounge'}>
                  {SHARED_AREA_TYPES.map((a) => (
                    <option key={a} value={a}>{m.campusAdmin[`area_${a}`]}</option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>
          <div className={ui.formRow}>
            <Field label={m.campusAdmin.floor} htmlFor="s-floor">
              <Input id="s-floor" name="floor" type="number" min={-5} max={60} defaultValue={sp?.floor ?? 0} required />
            </Field>
            <Field label={m.campusAdmin.capacity} htmlFor="s-cap">
              <Input id="s-cap" name="capacity" type="number" min={1} max={5000} defaultValue={sp?.capacity ?? 40} required />
            </Field>
          </div>
          <DialogActions>
            <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
            <Button type="submit" variant="primary" busy={busy}>{m.common.save}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}

/** Deleting a space asks once; if the space has history the service asks for a second, explicit confirmation (FR 3.5). */
export function DeleteSpace({ space }: { space: SpaceRow }) {
  const { m } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<{ occupancy: number; attendance: number } | null>(null);
  const { busy, flash, setFlash, run } = useSubmit();
  const attempt = async (confirm: boolean) => {
    setFlash(null);
    try {
      await api(`/campus/spaces/${space.id}${confirm ? '?confirm=true' : ''}`, { method: 'DELETE' });
      setOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'confirmation_required') {
        const d = (err.details ?? {}) as { occupancyRecords?: number; attendanceRecords?: number };
        setHistory({ occupancy: Math.max(0, d.occupancyRecords ?? 0), attendance: Math.max(0, d.attendanceRecords ?? 0) });
        return;
      }
      throw err;
    }
  };
  return (
    <>
      <Button size="small" variant="ghost" onClick={() => { setHistory(null); setFlash(null); setOpen(true); }} aria-label={`${m.common.delete} ${space.name}`}>
        {m.common.delete}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={fill(m.campusAdmin.deleteSpaceTitle, { name: space.name })} description={m.campusAdmin.deleteSpaceBody}>
        {history ? (
          <Notice tone="warn" live>
            {fill(m.campusAdmin.historyWarning, { occupancy: history.occupancy, attendance: history.attendance })}
          </Notice>
        ) : null}
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        <DialogActions>
          <Button onClick={() => setOpen(false)}>{m.common.cancel}</Button>
          <Button variant="danger" busy={busy} onClick={() => run(() => attempt(!!history))}>
            {history ? m.campusAdmin.confirmDelete : m.campusAdmin.deleteSpace}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
