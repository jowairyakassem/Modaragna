'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api, ApiError } from '@/lib/api-client';
import { pick } from '@/lib/pick';
import type { RoomInfo } from '@/lib/ops-types';
import { Button, Field, Input, Notice, Panel, Select, Textarea, ui } from '@/components/ui';
import { ConfirmButton } from '@/components/ui/confirm';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useSubmit } from '@/components/ui/use-submit';
import { useErrorText } from '@/components/ui/use-error';

type Ahead = { id: string; score: number; requesterName: string };

/** Review actions for administrators, and the requester's answer to a suggested room. */
export function RequestActions({ request, rooms, reviewer, requester, canCancel, suggestedName }: {
  request: { id: string; status: string; requestedSpaceId: string | null; suggestedSpaceId: string | null };
  rooms: RoomInfo[];
  reviewer: boolean;
  requester: boolean;
  canCancel: boolean;
  suggestedName: string;
}) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const { busy, flash, setFlash, run } = useSubmit();
  const [roomId, setRoomId] = useState(request.requestedSpaceId ?? rooms[0]?.id ?? '');
  const [ahead, setAhead] = useState<Ahead[] | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [note, setNote] = useState('');
  const base = `/allocation/requests/${request.id}`;
  const label = (r: RoomInfo) => `${r.buildingCode} ${pick(locale, r.name, r.nameAr)} · ${r.capacity}`;
  const done = () => router.refresh();

  async function approve(reason?: string) {
    setFlash(null);
    try {
      await api(`${base}/review`, { method: 'POST', body: { action: 'approve', spaceId: roomId, note: note || null, ...(reason ? { overrideReason: reason } : {}) } });
      setAhead(null);
      done();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'priority_override_required') {
        setAhead(((e.details as { ahead?: Ahead[] })?.ahead ?? []) as Ahead[]);
        return;
      }
      setFlash({ tone: 'bad', text: errorText(e) });
    }
  }

  const showReview = reviewer && rooms.length > 0;
  const showAnswer = requester && request.status === 'alternative_suggested';
  if (!reviewer && !showAnswer && !canCancel) return null;
  return (
    <Panel title={reviewer ? m.req.detail.decide : showAnswer ? m.req.detail.alternativeTitle : undefined}>
      <div className={ui.formGrid}>
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        {showReview ? (
          <>
            <Field label={m.req.detail.approveRoom} htmlFor="ra-room">
              <Select id="ra-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                {rooms.map((r) => <option key={r.id} value={r.id}>{label(r)}</option>)}
              </Select>
            </Field>
            <Field label={m.shared.note} htmlFor="ra-note" optional={m.shared.optional}>
              <Input id="ra-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            </Field>
            <div className={ui.formRow}>
              <Button variant="primary" busy={busy} onClick={() => run(() => approve())}>{m.req.detail.approve}</Button>
              <Button busy={busy} onClick={() => run(() => api(`${base}/review`, { method: 'POST', body: { action: 'suggest', spaceId: roomId, note: note || null } }).then(done))}>{m.req.detail.suggest}</Button>
            </div>
          </>
        ) : null}
        {reviewer ? (
          <form
            className={ui.formGrid}
            onSubmit={async (e) => {
              e.preventDefault();
              const text = String(new FormData(e.currentTarget).get('reject') ?? '');
              const ok = await run(() => api(`${base}/review`, { method: 'POST', body: { action: 'reject', note: text } }));
              if (ok !== undefined) done();
            }}
          >
            <Field label={m.req.detail.rejectNote} htmlFor="ra-reject">
              <Textarea id="ra-reject" name="reject" required minLength={5} maxLength={1000} rows={2} />
            </Field>
            <div><Button type="submit" variant="danger" busy={busy}>{m.req.detail.reject}</Button></div>
          </form>
        ) : null}
        {showAnswer ? (
          <>
            <p style={{ margin: 0 }}><strong>{suggestedName}</strong></p>
            <div className={ui.formRow}>
              <Button variant="primary" busy={busy} onClick={async () => { if ((await run(() => api(`${base}/respond`, { method: 'POST', body: { accept: true } }))) !== undefined) done(); }}>{m.req.detail.accept}</Button>
              <Button busy={busy} onClick={async () => { if ((await run(() => api(`${base}/respond`, { method: 'POST', body: { accept: false } }))) !== undefined) done(); }}>{m.req.detail.decline}</Button>
            </div>
          </>
        ) : null}
        {canCancel ? (
          <div>
            <ConfirmButton label={m.req.detail.cancel} title={m.req.detail.cancel} body={m.req.detail.cancelBody} onConfirm={() => api(`${base}/cancel`, { method: 'POST', body: {} }).then(done)} size="small" variant="ghost" />
          </div>
        ) : null}
      </div>
      <Dialog open={!!ahead} onOpenChange={(o) => !o && setAhead(null)} title={m.req.detail.overrideTitle} description={m.req.detail.overrideBody}>
        <ul>
          {(ahead ?? []).map((a) => <li key={a.id}>{a.requesterName} · {a.score}</li>)}
        </ul>
        <Field label={m.req.detail.overrideReason} htmlFor="ra-override">
          <Textarea id="ra-override" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} minLength={10} maxLength={500} rows={3} />
        </Field>
        <DialogActions>
          <Button onClick={() => setAhead(null)}>{m.common.cancel}</Button>
          <Button variant="primary" busy={busy} disabled={overrideReason.trim().length < 10} onClick={() => run(() => approve(overrideReason.trim()))}>{m.req.detail.approveAnyway}</Button>
        </DialogActions>
      </Dialog>
    </Panel>
  );
}
