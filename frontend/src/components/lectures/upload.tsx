'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Upload } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { ApiError, refreshSession } from '@/lib/api-client';
import { campusDate } from '@/lib/clock';
import { fill } from '@/lib/format';
import { Button, Field, Input, Notice, Select, Textarea, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useErrorText } from '@/components/ui/use-error';

const ACCEPT = '.mp3,.mp4,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,video/mp4,audio/x-m4a';
const MAX = 2 * 1024 * 1024 * 1024;

/** Sends the form with XMLHttpRequest so the upload can show progress. */
function send(form: FormData, onProgress: (p: number) => void): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/lectures/recordings');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.response });
    xhr.onerror = () => reject(new TypeError('network'));
    xhr.send(form);
  });
}

export function UploadButton({ courses }: { courses: { id: string; label: string }[] }) {
  const { m, f } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(campusDate());
  const [file, setFile] = useState<File | null>(null);
  const [transcript, setTranscript] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const tooBig = !!file && file.size > MAX;

  const submit = async () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    const build = () => {
      const fd = new FormData();
      fd.append('courseId', courseId);
      fd.append('title', title);
      fd.append('lectureDate', date);
      if (transcript.trim()) fd.append('transcript', transcript.trim());
      fd.append('file', file);
      return fd;
    };
    try {
      let res = await send(build(), setProgress);
      if (res.status === 401 && (await refreshSession())) res = await send(build(), setProgress);
      if (res.status >= 400) {
        const err = (res.body as { error?: { code: string; message: string } } | null)?.error;
        throw new ApiError(res.status, err?.code ?? 'internal_error', err?.message ?? '');
      }
      setDone(true);
      setProgress(null);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
      setProgress(null);
    }
  };

  const reset = () => {
    setTitle('');
    setFile(null);
    setTranscript('');
    setDone(false);
    setError(null);
  };

  return (
    <>
      <Button variant="primary" onClick={() => { reset(); setOpen(true); }} disabled={!courses.length}>
        <Upload size={16} aria-hidden />
        {m.recordings.upload}
      </Button>
      <Dialog open={open} onOpenChange={(o) => progress === null && setOpen(o)} title={m.recordings.uploadTitle}>
        {done ? (
          <>
            <Notice tone="ok" live>{m.recordings.uploaded}</Notice>
            <DialogActions>
              <Button variant="primary" onClick={() => setOpen(false)}>{m.common.done}</Button>
            </DialogActions>
          </>
        ) : (
          <form className={ui.formGrid} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            {error ? <Notice tone="bad" live>{error}</Notice> : null}
            <Field label={m.recordings.course} htmlFor="u-course">
              <Select id="u-course" value={courseId} onChange={(e) => setCourseId(e.target.value)} required>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </Select>
            </Field>
            <div className={ui.formRow}>
              <Field label={m.recordings.lectureTitle} htmlFor="u-title">
                <Input id="u-title" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={160} />
              </Field>
              <Field label={m.recordings.lectureDate} htmlFor="u-date">
                <Input id="u-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </Field>
            </div>
            <Field label={m.recordings.file} htmlFor="u-file" hint={file ? `${file.name} · ${f.bytes(file.size)}` : m.recordings.fileHint} error={tooBig ? m.errors.file_too_large : undefined}>
              <Input id="u-file" type="file" accept={ACCEPT} required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label={m.recordings.transcript} htmlFor="u-tx" optional={m.common.optional} hint={m.recordings.transcriptHint}>
              <Textarea id="u-tx" value={transcript} onChange={(e) => setTranscript(e.target.value)} rows={4} />
            </Field>
            {progress !== null ? (
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={fill(m.recordings.uploading, { percent: f.percent(progress) })}>
                <div style={{ height: 6, background: 'var(--mist)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ width: `${progress * 100}%`, height: '100%', background: 'var(--series-1)' }} />
                </div>
                <p className={ui.hint} style={{ marginBlockStart: 6 }}>{fill(m.recordings.uploading, { percent: f.percent(progress) })}</p>
              </div>
            ) : null}
            <DialogActions>
              <Button onClick={() => setOpen(false)} disabled={progress !== null}>{m.common.cancel}</Button>
              <Button type="submit" variant="primary" busy={progress !== null} disabled={!file || tooBig || title.trim().length < 2 || !courseId}>
                {m.recordings.upload}
              </Button>
            </DialogActions>
          </form>
        )}
      </Dialog>
    </>
  );
}
