'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FlaskConical, Plus } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { WEEK } from '@/lib/clock';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { Course, TimetableSession, Weekday } from '@/lib/types';
import { Button, Field, Input, Notice, Select, Tag, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useErrorText } from '@/components/ui/use-error';
import { WeekGrid } from './week-grid';
import s from './timetable.module.css';

export type Room = { id: string; name: string; nameAr: string | null; buildingCode: string; capacity: number; kind: string };

type Draft = { id?: string; courseId: string; instructorId: string; roomId: string; weekday: Weekday; startTime: string; endTime: string };
type Simulation = {
  id: string;
  room: { name: string; nameAr: string | null; building: string; capacity: number };
  enrolled: number;
  overCapacity: boolean;
  averageAttendance: number | null;
  averageBasedOn: number;
  clashes: { kind: 'room' | 'instructor'; course: string | null; weekday: Weekday; startTime: string; endTime: string }[];
  canApply: boolean;
};

const EMPTY: Draft = { courseId: '', instructorId: '', roomId: '', weekday: 'sun', startTime: '10:00', endTime: '11:30' };

export function TimetableEditor({ sessions, courses, rooms }: { sessions: TimetableSession[]; courses: Course[]; rooms: Room[] }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [roomFilter, setRoomFilter] = useState('');
  const [instrFilter, setInstrFilter] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [simDraft, setSimDraft] = useState<Omit<Draft, 'courseId' | 'instructorId'> & { sessionId: string }>({ sessionId: '', roomId: '', weekday: 'sun', startTime: '10:00', endTime: '11:30' });
  const [sim, setSim] = useState<Simulation | null>(null);

  const instructors = useMemo(() => {
    const map = new Map<string, string>();
    for (const x of sessions) map.set(x.instructorId, pick(locale, x.instructor.fullName, x.instructor.fullNameAr));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sessions, locale]);
  const shown = sessions.filter((x) => (!roomFilter || x.roomId === roomFilter) && (!instrFilter || x.instructorId === instrFilter));
  const course = courses.find((c) => c.id === draft?.courseId);
  const timeBad = (a: string, b: string) => a >= b;

  const openEdit = (x: TimetableSession) => {
    setError(null);
    setDraft({ id: x.id, courseId: x.courseId, instructorId: x.instructorId, roomId: x.roomId, weekday: x.weekday, startTime: x.startTime, endTime: x.endTime });
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const body = { courseId: draft.courseId, instructorId: draft.instructorId, roomId: draft.roomId, weekday: draft.weekday, startTime: draft.startTime, endTime: draft.endTime };
      if (draft.id) await api(`/timetable/sessions/${draft.id}`, { method: 'PATCH', body });
      else await api('/timetable/sessions', { method: 'POST', body });
      setDraft(null);
      setFlash(m.timetable.saved);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!draft?.id) return;
    setBusy(true);
    try {
      await api(`/timetable/sessions/${draft.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      setDraft(null);
      setFlash(m.timetable.deleted);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const runSim = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ simulation: Simulation }>('/timetable/simulations', { method: 'POST', body: simDraft });
      setSim(r.simulation);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const finishSim = async (action: 'apply' | 'discard') => {
    if (!sim) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/timetable/simulations/${sim.id}/${action}`, { method: 'POST' });
      setSimOpen(false);
      setSim(null);
      setFlash(action === 'apply' ? m.timetable.applied : m.timetable.discarded);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const roomOptions = rooms.map((r) => (
    <option key={r.id} value={r.id}>
      {r.buildingCode} {pick(locale, r.name, r.nameAr)} ({r.capacity})
    </option>
  ));
  const dayOptions = WEEK.map((d) => (
    <option key={d} value={d}>
      {m.days[d]}
    </option>
  ));

  return (
    <>
      <div className={ui.pageHead} style={{ marginBlockEnd: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <Field label={m.timetable.filterRoom} htmlFor="f-room">
            <Select id="f-room" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
              <option value="">{m.timetable.allRooms}</option>
              {roomOptions}
            </Select>
          </Field>
          <Field label={m.timetable.filterInstructor} htmlFor="f-instr">
            <Select id="f-instr" value={instrFilter} onChange={(e) => setInstrFilter(e.target.value)}>
              <option value="">{m.timetable.allInstructors}</option>
              {instructors.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className={ui.pageActions}>
          <Button
            onClick={() => {
              setSim(null);
              setError(null);
              setSimDraft({ sessionId: sessions[0]?.id ?? '', roomId: sessions[0]?.roomId ?? rooms[0]?.id ?? '', weekday: sessions[0]?.weekday ?? 'sun', startTime: sessions[0]?.startTime ?? '10:00', endTime: sessions[0]?.endTime ?? '11:30' });
              setSimOpen(true);
            }}
            disabled={!sessions.length}
          >
            <FlaskConical size={16} aria-hidden />
            {m.timetable.simulate}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setError(null);
              setDraft({ ...EMPTY, roomId: rooms[0]?.id ?? '' });
            }}
            disabled={!rooms.length}
          >
            <Plus size={16} aria-hidden />
            {m.timetable.add}
          </Button>
        </div>
      </div>
      {flash ? (
        <div style={{ marginBlockEnd: '1rem' }}>
          <Notice tone="ok" live>
            {flash}
          </Notice>
        </div>
      ) : null}
      {!rooms.length ? <Notice tone="warn">{m.timetable.noTeachingRooms}</Notice> : null}
      <WeekGrid sessions={shown} onSelect={openEdit} />

      <Dialog open={!!draft && !confirmDelete} onOpenChange={(o) => !o && setDraft(null)} title={draft?.id ? m.timetable.editTitle : m.timetable.addTitle}>
        {draft ? (
          <form
            className={ui.formGrid}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {error ? <Notice tone="bad" live>{error}</Notice> : null}
            <Field label={m.common.course} htmlFor="d-course">
              <Select
                id="d-course"
                required
                value={draft.courseId}
                onChange={(e) => {
                  const c = courses.find((x) => x.id === e.target.value);
                  setDraft({ ...draft, courseId: e.target.value, instructorId: c?.instructors[0]?.id ?? '' });
                }}
              >
                <option value="">{m.timetable.pickCourse}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {pick(locale, c.title, c.titleAr)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={m.common.instructor} htmlFor="d-instr">
              <Select id="d-instr" required value={draft.instructorId} onChange={(e) => setDraft({ ...draft, instructorId: e.target.value })} disabled={!course}>
                <option value="">{m.timetable.pickInstructor}</option>
                {course?.instructors.map((i) => (
                  <option key={i.id} value={i.id}>
                    {pick(locale, i.fullName, i.fullNameAr)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={m.common.room} htmlFor="d-room">
              <Select id="d-room" required value={draft.roomId} onChange={(e) => setDraft({ ...draft, roomId: e.target.value })}>
                <option value="">{m.timetable.pickRoom}</option>
                {roomOptions}
              </Select>
            </Field>
            <div className={ui.formRow}>
              <Field label={m.timetable.weekday} htmlFor="d-day">
                <Select id="d-day" value={draft.weekday} onChange={(e) => setDraft({ ...draft, weekday: e.target.value as Weekday })}>
                  {dayOptions}
                </Select>
              </Field>
              <Field label={m.timetable.start} htmlFor="d-start">
                <Input id="d-start" type="time" step={300} required value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} />
              </Field>
              <Field label={m.timetable.end} htmlFor="d-end" error={timeBad(draft.startTime, draft.endTime) ? m.timetable.timeOrder : undefined}>
                <Input id="d-end" type="time" step={300} required value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} aria-invalid={timeBad(draft.startTime, draft.endTime)} />
              </Field>
            </div>
            <DialogActions>
              {draft.id ? (
                <Button variant="danger" onClick={() => setConfirmDelete(true)} style={{ marginInlineEnd: 'auto' }}>
                  {m.common.delete}
                </Button>
              ) : null}
              <Button onClick={() => setDraft(null)}>{m.common.cancel}</Button>
              <Button type="submit" variant="primary" busy={busy} disabled={!draft.courseId || !draft.instructorId || !draft.roomId || timeBad(draft.startTime, draft.endTime)}>
                {m.common.save}
              </Button>
            </DialogActions>
          </form>
        ) : null}
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete} title={m.timetable.deleteTitle} description={m.timetable.deleteBody}>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(false)}>{m.common.cancel}</Button>
          <Button variant="danger" busy={busy} onClick={remove}>
            {m.common.delete}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={simOpen}
        onOpenChange={(o) => {
          if (!o && sim) void finishSim('discard');
          else setSimOpen(o);
        }}
        title={m.timetable.simulateTitle}
        description={m.timetable.simulateLead}
      >
        <div className={ui.formGrid}>
          {error ? <Notice tone="bad" live>{error}</Notice> : null}
          <Field label={m.timetable.session} htmlFor="s-session">
            <Select
              id="s-session"
              value={simDraft.sessionId}
              disabled={!!sim}
              onChange={(e) => {
                const x = sessions.find((y) => y.id === e.target.value);
                if (x) setSimDraft({ sessionId: x.id, roomId: x.roomId, weekday: x.weekday, startTime: x.startTime, endTime: x.endTime });
              }}
            >
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.course.code} · {m.days[x.weekday]} {x.startTime}–{x.endTime} · {x.room.building} {pick(locale, x.room.name, x.room.nameAr)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={m.common.room} htmlFor="s-room">
            <Select id="s-room" value={simDraft.roomId} disabled={!!sim} onChange={(e) => setSimDraft({ ...simDraft, roomId: e.target.value })}>
              {roomOptions}
            </Select>
          </Field>
          <div className={ui.formRow}>
            <Field label={m.timetable.weekday} htmlFor="s-day">
              <Select id="s-day" value={simDraft.weekday} disabled={!!sim} onChange={(e) => setSimDraft({ ...simDraft, weekday: e.target.value as Weekday })}>
                {dayOptions}
              </Select>
            </Field>
            <Field label={m.timetable.start} htmlFor="s-start">
              <Input id="s-start" type="time" step={300} value={simDraft.startTime} disabled={!!sim} onChange={(e) => setSimDraft({ ...simDraft, startTime: e.target.value })} />
            </Field>
            <Field label={m.timetable.end} htmlFor="s-end" error={timeBad(simDraft.startTime, simDraft.endTime) ? m.timetable.timeOrder : undefined}>
              <Input id="s-end" type="time" step={300} value={simDraft.endTime} disabled={!!sim} onChange={(e) => setSimDraft({ ...simDraft, endTime: e.target.value })} />
            </Field>
          </div>
          {sim ? (
            <div className={s.impact} aria-live="polite">
              <h3>{m.timetable.impact}</h3>
              <div>
                <strong>{m.timetable.roomFit}: </strong>
                {sim.overCapacity ? (
                  <Tag tone="bad" icon={<AlertTriangle size={14} aria-hidden />}>
                    {fill(m.timetable.tooSmall, { enrolled: sim.enrolled, capacity: sim.room.capacity })}
                  </Tag>
                ) : (
                  <Tag tone="ok" icon={<CheckCircle2 size={14} aria-hidden />}>
                    {fill(m.timetable.fits, { enrolled: sim.enrolled, capacity: sim.room.capacity })}
                  </Tag>
                )}
              </div>
              <div>
                {sim.averageAttendance === null
                  ? m.timetable.noAverage
                  : fill(m.timetable.averageAttendance, { n: sim.averageAttendance, sessions: sim.averageBasedOn })}
              </div>
              <div>
                <strong>{m.timetable.clashes}: </strong>
                {sim.clashes.length === 0 ? (
                  m.timetable.noClashes
                ) : (
                  <ul style={{ margin: '0.25rem 0 0', paddingInlineStart: '1.25rem' }}>
                    {sim.clashes.map((c, i) => (
                      <li key={i}>
                        {fill(m.timetable.clashWith, {
                          kind: m.timetable[`clash_${c.kind}`],
                          course: c.course ?? '',
                          day: m.days[c.weekday],
                          start: c.startTime,
                          end: c.endTime,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
          <DialogActions>
            {sim ? (
              <>
                <Button busy={busy} onClick={() => finishSim('discard')}>
                  {m.timetable.discard}
                </Button>
                <Button variant="primary" busy={busy} disabled={!sim.canApply} onClick={() => finishSim('apply')}>
                  {m.timetable.apply}
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => setSimOpen(false)}>{m.common.cancel}</Button>
                <Button variant="primary" busy={busy} onClick={runSim} disabled={!simDraft.sessionId || timeBad(simDraft.startTime, simDraft.endTime)}>
                  {m.timetable.simulateRun}
                </Button>
              </>
            )}
          </DialogActions>
        </div>
      </Dialog>
    </>
  );
}
