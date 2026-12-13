'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleSlash, Maximize2, QrCode, Search } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Button, Field, Input, Notice, Panel, Tag, Textarea, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useErrorText } from '@/components/ui/use-error';
import s from './roster.module.css';

type Student = {
  studentId: string;
  fullName: string;
  fullNameAr: string | null;
  studentNumber: string | null;
  status: 'present' | 'absent' | null;
  recordedAt: string | null;
  method: 'face_recognition' | 'qr_code' | 'instructor_correction' | null;
  corrections: unknown[];
};
export type RosterData = {
  occurrence: { id: string; startsAt: string; endsAt: string; method: 'qr_code' | 'face_recognition'; closedAt: string | null; peakDetected: number | null };
  course: { code: string; title: string; titleAr: string | null };
  enrolled: number;
  present: number;
  students: Student[];
};
type Qr = { svg: string; short: string; expiresAt: string; url: string };

const QR_LIFETIME_MS = 30_000;

/** A ring that empties as the current QR code runs out, with the seconds left in the middle. */
function CountdownRing({ fraction, seconds }: { fraction: number; seconds: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <svg className={s.ring} viewBox="0 0 48 48" width={48} height={48} aria-hidden data-low={seconds <= 5}>
      <circle cx={24} cy={24} r={r} className={s.ringTrack} />
      <circle cx={24} cy={24} r={r} className={s.ringFill} strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} transform="rotate(-90 24 24)" />
      <text x={24} y={24} dy="0.35em" textAnchor="middle" className={s.ringText}>
        {seconds}
      </text>
    </svg>
  );
}

export function Roster({ initial }: { initial: RosterData }) {
  const { m, f, locale } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<'all' | 'present' | 'absent'>('all');
  const [q, setQ] = useState('');
  const [qr, setQr] = useState<Qr | null>(null);
  const [showQr, setShowQr] = useState(initial.occurrence.method === 'qr_code' && !initial.occurrence.closedAt);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [msLeft, setMsLeft] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [fix, setFix] = useState<{ student: Student; status: 'present' | 'absent' } | null>(null);
  const [reason, setReason] = useState('');
  const open = !data.occurrence.closedAt && new Date(data.occurrence.endsAt) > new Date();
  const id = data.occurrence.id;

  const reload = useCallback(async () => {
    const r = await api<RosterData>(`/attendance/occurrences/${id}`).catch(() => null);
    if (r) setData(r);
  }, [id]);

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => document.visibilityState === 'visible' && void reload(), 10_000);
    return () => clearInterval(t);
  }, [open, reload]);

  // Fetch a new code just as the current one expires.
  useEffect(() => {
    if (!showQr || !open) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const load = async () => {
      const r = await api<Qr>(`/attendance/occurrences/${id}/qr`).catch(() => null);
      if (cancelled) return;
      if (r) {
        setQr(r);
        timer = setTimeout(load, Math.max(1000, new Date(r.expiresAt).getTime() - Date.now() + 300));
      } else timer = setTimeout(load, 5000);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showQr, open, id]);

  useEffect(() => {
    if (!qr) return;
    const tick = () => {
      const ms = Math.max(0, new Date(qr.expiresAt).getTime() - Date.now());
      setMsLeft(ms);
      setSecondsLeft(Math.ceil(ms / 1000));
    };
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [qr]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return data.students
      .filter((x) => (filter === 'all' ? true : filter === 'present' ? x.status === 'present' : x.status !== 'present'))
      .filter((x) => !term || x.fullName.toLowerCase().includes(term) || (x.fullNameAr ?? '').includes(term) || (x.studentNumber ?? '').includes(term))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [data.students, filter, q]);

  const submitFix = async () => {
    if (!fix) return;
    setBusy(true);
    try {
      await api(`/attendance/occurrences/${id}/students/${fix.student.studentId}/correction`, { method: 'POST', body: { status: fix.status, reason } });
      setFix(null);
      setReason('');
      setFlash({ tone: 'ok', text: m.teaching.corrected });
      await reload();
    } catch (e) {
      setFlash({ tone: 'bad', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const fullscreen = () => document.getElementById('qr-panel')?.requestFullscreen?.().catch(() => undefined);

  return (
    <div className={s.layout}>
      <div className={s.main}>
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        <div className={s.summary}>
          <div>
            <span className={s.big}>{data.present}</span>
            <span className={s.of}> / {data.enrolled}</span>
          </div>
          <div className={s.summaryMeta}>
            {open ? (
              <Tag tone="info">{m.teaching.live}</Tag>
            ) : (
              <Tag>{m.teaching.closed}</Tag>
            )}
            <span>{m.teaching[`method_${data.occurrence.method}`]}</span>
            {data.occurrence.method === 'face_recognition' && data.occurrence.peakDetected ? <span>{fill(m.teaching.peakDetected, { n: data.occurrence.peakDetected })}</span> : null}
          </div>
          <div className={ui.pageActions}>
            {open && data.occurrence.method === 'qr_code' ? (
              <Button onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
                <QrCode size={16} aria-hidden />
                {showQr ? m.teaching.hideQr : m.teaching.showQr}
              </Button>
            ) : null}
            {open ? (
              <Button variant="danger" onClick={() => setConfirmClose(true)}>
                {m.teaching.close}
              </Button>
            ) : null}
          </div>
        </div>

        <Panel flush>
          <div className={s.tools}>
            <div className={ui.segmented} role="group">
              {(['all', 'present', 'absent'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                  {k === 'all' ? m.teaching.filterAll : k === 'present' ? m.teaching.filterPresent : m.teaching.filterAbsent}
                </button>
              ))}
            </div>
            <div className={s.search}>
              <Search size={16} aria-hidden />
              <Input aria-label={m.teaching.search} placeholder={m.teaching.search} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>{m.teaching.student}</th>
                  <th>{m.teaching.status}</th>
                  <th>{m.teaching.method}</th>
                  <th>{m.teaching.time}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.studentId}>
                    <td>
                      <div className={ui.cellMain}>{pick(locale, x.fullName, x.fullNameAr)}</div>
                      <div className={ui.cellSub}>{x.studentNumber}</div>
                    </td>
                    <td>
                      {x.status === 'present' ? (
                        <Tag tone="ok" icon={<CheckCircle2 size={14} aria-hidden />}>{m.attendance.present}</Tag>
                      ) : (
                        <Tag icon={<CircleSlash size={14} aria-hidden />}>{x.status === 'absent' ? m.attendance.absent : m.teaching.filterAbsent}</Tag>
                      )}
                    </td>
                    <td className={ui.cellSub}>{x.method ? m.attendance[`method_${x.method}`] : '—'}</td>
                    <td className="num">{x.recordedAt ? f.time(x.recordedAt) : '—'}</td>
                    <td style={{ textAlign: 'end' }}>
                      <Button size="small" variant="ghost" onClick={() => setFix({ student: x, status: x.status === 'present' ? 'absent' : 'present' })}>
                        {x.status === 'present' ? m.teaching.markAbsent : m.teaching.markPresent}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {open ? <p className={ui.hint} style={{ padding: '0.75rem 1rem' }}>{m.teaching.autoRefresh}</p> : null}
        </Panel>
      </div>

      {showQr && open ? (
        <aside className={s.qr} id="qr-panel">
          <p className={s.qrLead}>{m.teaching.qrLead}</p>
          {qr ? (
            <>
              <div key={qr.short} className={s.qrImage} role="img" aria-label="QR" dangerouslySetInnerHTML={{ __html: qr.svg }} />
              <div className={s.codeRow}>
                <div className={s.code} aria-live="polite" dir="ltr">
                  {qr.short}
                </div>
                <CountdownRing fraction={Math.min(1, msLeft / QR_LIFETIME_MS)} seconds={secondsLeft} />
              </div>
              <p className={s.qrMeta}>{fill(m.teaching.nextCode, { seconds: secondsLeft })}</p>
            </>
          ) : (
            <p className={s.qrMeta}>{m.common.loading}</p>
          )}
          <Button size="small" variant="ghost" onClick={fullscreen}>
            <Maximize2 size={14} aria-hidden />
            {m.teaching.fullscreen}
          </Button>
        </aside>
      ) : null}

      <Dialog open={confirmClose} onOpenChange={setConfirmClose} title={m.teaching.closeTitle} description={m.teaching.closeBody}>
        <DialogActions>
          <Button onClick={() => setConfirmClose(false)}>{m.common.cancel}</Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/attendance/occurrences/${id}/close`, { method: 'POST' });
                setConfirmClose(false);
                setShowQr(false);
                setFlash({ tone: 'ok', text: m.teaching.closedOk });
                await reload();
              } catch (e) {
                setFlash({ tone: 'bad', text: errorText(e) });
                setConfirmClose(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {m.teaching.close}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!fix} onOpenChange={(o) => !o && setFix(null)} title={fix ? fill(m.teaching.correctionTitle, { name: pick(locale, fix.student.fullName, fix.student.fullNameAr) }) : ''}>
        {fix ? (
          <form
            className={ui.formGrid}
            onSubmit={(e) => {
              e.preventDefault();
              void submitFix();
            }}
          >
            <div className={ui.segmented} role="group">
              <button type="button" aria-pressed={fix.status === 'present'} onClick={() => setFix({ ...fix, status: 'present' })}>
                {m.attendance.present}
              </button>
              <button type="button" aria-pressed={fix.status === 'absent'} onClick={() => setFix({ ...fix, status: 'absent' })}>
                {m.attendance.absent}
              </button>
            </div>
            <Field label={m.teaching.reason} htmlFor="reason" hint={m.teaching.reasonHint}>
              <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} minLength={5} required />
            </Field>
            <DialogActions>
              <Button onClick={() => setFix(null)}>{m.common.cancel}</Button>
              <Button type="submit" variant="primary" busy={busy} disabled={reason.trim().length < 5}>
                {m.common.save}
              </Button>
            </DialogActions>
          </form>
        ) : null}
      </Dialog>
    </div>
  );
}
