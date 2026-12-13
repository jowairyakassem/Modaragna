'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Eye, EyeOff, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import type { MinutesContent } from '@/lib/types';
import type { ReviewData } from '@/app/(app)/lectures/recordings/[id]/page';
import { Button, Field, Input, Notice, Panel, Textarea, ui } from '@/components/ui';
import { Dialog, DialogActions } from '@/components/ui/dialog';
import { useErrorText } from '@/components/ui/use-error';
import { AutoRefresh } from '@/components/auto-refresh';
import { RecordingStatusTag } from './status';
import s from './review.module.css';

const lines = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);

export function MinutesReview({ data }: { data: ReviewData }) {
  const { m, f } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const { recording, minutes, transcript } = data;
  const [content, setContent] = useState<MinutesContent | null>(minutes?.content ?? null);
  const [concepts, setConcepts] = useState((minutes?.content.keyConcepts ?? []).join('\n'));
  const [actions, setActions] = useState((minutes?.content.actionItems ?? []).join('\n'));
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [showTx, setShowTx] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const published = minutes?.status === 'published';
  const processing = recording.status === 'uploaded' || recording.status === 'processing';

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setFlash(null);
    try {
      await fn();
      setFlash({ tone: 'ok', text: ok });
      router.refresh();
    } catch (e) {
      setFlash({ tone: 'bad', text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const current = (): MinutesContent | null => (content ? { ...content, keyConcepts: lines(concepts), actionItems: lines(actions) } : null);
  const save = () => act('save', () => api(`/minutes/recordings/${recording.id}`, { method: 'PUT', body: current() }), m.review.saved);
  const setQ = (i: number, patch: Partial<MinutesContent['quiz'][number]>) =>
    content && setContent({ ...content, quiz: content.quiz.map((q, j) => (j === i ? { ...q, ...patch } : q)) });

  return (
    <div className={s.layout}>
      {processing ? <AutoRefresh seconds={5} /> : null}
      <div className={s.main}>
        {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
        {processing ? <Notice tone="info">{m.review.processing}</Notice> : null}
        {recording.status === 'failed' ? (
          <Notice tone="bad">
            {fill(m.review.failed, { reason: recording.failureReason ?? m.common.unknown })}{' '}
            <Button size="small" busy={busy === 'retry'} onClick={() => act('retry', () => api(`/lectures/recordings/${recording.id}/retry`, { method: 'POST' }), m.review.processing)}>
              <RotateCcw size={14} aria-hidden />
              {m.review.retry}
            </Button>
          </Notice>
        ) : null}

        {content && minutes ? (
          <>
            <div className={s.bar}>
              <span className={published ? s.pubOn : s.pubOff}>{published ? m.review.published : m.review.draft}</span>
              <div className={ui.pageActions}>
                {published ? (
                  <Button busy={busy === 'unpublish'} onClick={() => act('unpublish', () => api(`/minutes/recordings/${recording.id}/unpublish`, { method: 'POST' }), m.review.unpublishedOk)}>
                    {m.review.unpublish}
                  </Button>
                ) : (
                  <>
                    <Button busy={busy === 'save'} onClick={save} disabled={content.quiz.length < 5}>
                      {m.review.save}
                    </Button>
                    <Button
                      variant="primary"
                      busy={busy === 'publish'}
                      disabled={content.quiz.length < 5}
                      onClick={() =>
                        act(
                          'publish',
                          async () => {
                            await api(`/minutes/recordings/${recording.id}`, { method: 'PUT', body: current() });
                            await api(`/minutes/recordings/${recording.id}/publish`, { method: 'POST' });
                          },
                          m.review.publishedOk,
                        )
                      }
                    >
                      {m.review.publish}
                    </Button>
                  </>
                )}
              </div>
            </div>
            {published ? <Notice tone="info">{m.review.publishedNote}</Notice> : null}
            <fieldset disabled={published} className={s.fields}>
              <Panel title={m.review.summary}>
                <Textarea aria-label={m.review.summary} value={content.summary} rows={8} onChange={(e) => setContent({ ...content, summary: e.target.value })} />
                <p className={ui.hint} style={{ marginBlockStart: 8 }}>
                  {minutes.generator === 'claude' ? m.review.generatedBy_claude : m.review.generatedBy_builtin}
                  {minutes.editedAt ? ` ${fill(m.review.history, { time: f.dateTime(minutes.editedAt) })}` : ''}
                </p>
              </Panel>
              <div className={s.two}>
                <Panel title={m.review.keyConcepts}>
                  <Field label={m.review.keyConcepts} htmlFor="concepts" hint={m.review.keyConceptsHint}>
                    <Textarea id="concepts" value={concepts} rows={7} onChange={(e) => setConcepts(e.target.value)} />
                  </Field>
                </Panel>
                <Panel title={m.review.actionItems}>
                  <Field label={m.review.actionItems} htmlFor="actions" hint={m.review.actionItemsHint}>
                    <Textarea id="actions" value={actions} rows={7} onChange={(e) => setActions(e.target.value)} />
                  </Field>
                </Panel>
              </div>
              <Panel
                title={m.review.quiz}
                description={m.review.quizHint}
                actions={
                  <Button size="small" onClick={() => setContent({ ...content, quiz: [...content.quiz, { question: '', options: ['', ''], answerIndex: 0 }] })}>
                    <Plus size={14} aria-hidden />
                    {m.review.addQuestion}
                  </Button>
                }
              >
                {content.quiz.length < 5 ? <Notice tone="warn">{m.review.minQuiz}</Notice> : null}
                <ol className={s.quiz}>
                  {content.quiz.map((q, i) => (
                    <li key={i} className={s.q}>
                      <div className={s.qHead}>
                        <Field label={fill(m.review.question, { n: i + 1 })} htmlFor={`q${i}`}>
                          <Input id={`q${i}`} value={q.question} onChange={(e) => setQ(i, { question: e.target.value })} />
                        </Field>
                        <Button variant="ghost" size="icon" aria-label={m.review.removeQuestion} onClick={() => setContent({ ...content, quiz: content.quiz.filter((_, j) => j !== i) })}>
                          <Trash2 size={16} aria-hidden />
                        </Button>
                      </div>
                      <div className={s.opts} role="radiogroup" aria-label={m.review.correctAnswer}>
                        {q.options.map((o, j) => (
                          <div key={j} className={s.opt}>
                            <input type="radio" name={`ans${i}`} checked={q.answerIndex === j} onChange={() => setQ(i, { answerIndex: j })} aria-label={`${m.review.correctAnswer}: ${fill(m.review.option, { n: j + 1 })}`} />
                            <Input value={o} aria-label={fill(m.review.option, { n: j + 1 })} onChange={(e) => setQ(i, { options: q.options.map((x, k) => (k === j ? e.target.value : x)) })} />
                            {q.options.length > 2 ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={m.common.delete}
                                onClick={() => setQ(i, { options: q.options.filter((_, k) => k !== j), answerIndex: q.answerIndex >= j && q.answerIndex > 0 ? q.answerIndex - 1 : q.answerIndex })}
                              >
                                <X size={14} aria-hidden />
                              </Button>
                            ) : null}
                          </div>
                        ))}
                        {q.options.length < 6 ? (
                          <Button variant="ghost" size="small" onClick={() => setQ(i, { options: [...q.options, ''] })}>
                            <Plus size={14} aria-hidden />
                            {m.review.addOption}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </Panel>
            </fieldset>
          </>
        ) : null}
      </div>

      <aside className={s.side}>
        <Panel title={m.review.listen} actions={<RecordingStatusTag status={recording.status} />}>
          <div className={s.media}>
            {recording.format === 'mp4' ? (
              <video controls preload="metadata" src={`/api/lectures/recordings/${recording.id}/media`} style={{ width: '100%' }} />
            ) : (
              <audio controls preload="metadata" src={`/api/lectures/recordings/${recording.id}/media`} style={{ width: '100%' }} />
            )}
            <p className={ui.hint} dir="ltr" style={{ textAlign: 'start' }}>{recording.originalName}</p>
          </div>
        </Panel>
        {transcript ? (
          <Panel
            title={m.review.transcript}
            description={m.review[`transcriptSource_${transcript.source}` as keyof typeof m.review] ?? transcript.source}
            actions={
              <Button size="small" variant="ghost" onClick={() => setShowTx((v) => !v)} aria-expanded={showTx}>
                {showTx ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                {showTx ? m.review.hideTranscript : m.review.showTranscript}
              </Button>
            }
          >
            {showTx ? <div className={s.transcript}>{transcript.text}</div> : null}
          </Panel>
        ) : null}
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={16} aria-hidden />
          {m.review.deleteRecording}
        </Button>
      </aside>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete} title={m.review.deleteTitle} description={m.review.deleteBody}>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(false)}>{m.common.cancel}</Button>
          <Button
            variant="danger"
            busy={busy === 'delete'}
            onClick={async () => {
              setBusy('delete');
              try {
                await api(`/lectures/recordings/${recording.id}`, { method: 'DELETE' });
                router.push('/lectures');
              } catch (e) {
                setFlash({ tone: 'bad', text: errorText(e) });
                setConfirmDelete(false);
                setBusy(null);
              }
            }}
          >
            {m.common.delete}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
