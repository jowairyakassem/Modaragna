'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BookOpen, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Notice, Panel, Select, Textarea, ui } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';
import s from './ask.module.css';

type Source = { minutesId: string; lectureTitle: string; lectureDate: string };
type Answer = { answerId: string; found: boolean; answer: string | null; sources: Source[] };
export type HistoryItem = { id: string; question: string; askedAt: string; answerId: string; found: boolean; text: string | null; sources: Source[]; helpful: boolean | null };

export function AskBox({ courses, history: initial }: { courses: { id: string; label: string }[]; history: HistoryItem[] }) {
  const { m, f } = useI18n();
  const errorText = useErrorText();
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<(Answer & { question: string }) | null>(null);
  const [rated, setRated] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState(initial);

  const ask = async () => {
    if (q.trim().length < 3) return setError(m.ask.tooShort);
    setBusy(true);
    setError(null);
    try {
      const r = await api<Answer>('/search/ask', { method: 'POST', body: { question: q.trim(), ...(course ? { courseId: course } : {}) } });
      setAnswer({ ...r, question: q.trim() });
      setHistory((h) => [{ id: r.answerId, question: q.trim(), askedAt: new Date().toISOString(), answerId: r.answerId, found: r.found, text: r.answer, sources: r.sources, helpful: null }, ...h].slice(0, 20));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const rate = async (id: string, helpful: boolean) => {
    setRated((r) => ({ ...r, [id]: helpful }));
    await api(`/search/answers/${id}/rating`, { method: 'POST', body: { helpful } }).catch(() => undefined);
  };

  const sources = (list: Source[]) => (
    <div className={s.sources}>
      <span>{m.ask.sources}</span>
      {list.map((x) => (
        <Link key={x.minutesId} href={`/lectures/minutes/${x.minutesId}`} className={s.source}>
          <BookOpen size={14} aria-hidden />
          {x.lectureTitle} · {f.date(x.lectureDate)}
        </Link>
      ))}
    </div>
  );

  return (
    <div className={s.layout}>
      <div className={s.main}>
        <form
          className={s.form}
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <Field label={m.ask.label} htmlFor="q" error={error ?? undefined}>
            <Textarea
              id="q"
              value={q}
              rows={3}
              maxLength={500}
              placeholder={m.ask.placeholder}
              dir="auto"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void ask();
                }
              }}
            />
          </Field>
          <div className={s.formFoot}>
            <Field label={m.ask.course} htmlFor="course">
              <Select id="course" value={course} onChange={(e) => setCourse(e.target.value)}>
                <option value="">{m.ask.allCourses}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" busy={busy}>
              {busy ? m.ask.asking : m.ask.submit}
            </Button>
          </div>
        </form>

        {answer ? (
          <section className={s.answer} aria-live="polite">
            <p className={s.question} dir="auto">{answer.question}</p>
            {answer.found && answer.answer ? (
              <>
                <p className={s.answerText} dir="auto">{answer.answer}</p>
                {sources(answer.sources)}
                <div className={s.rate}>
                  {rated[answer.answerId] !== undefined ? (
                    <span>{m.ask.thanks}</span>
                  ) : (
                    <>
                      <span>{m.ask.helpful}</span>
                      <Button size="small" variant="ghost" onClick={() => rate(answer.answerId, true)} aria-label={m.common.yes}>
                        <ThumbsUp size={16} aria-hidden />
                      </Button>
                      <Button size="small" variant="ghost" onClick={() => rate(answer.answerId, false)} aria-label={m.common.no}>
                        <ThumbsDown size={16} aria-hidden />
                      </Button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <Notice tone="warn">
                {m.ask.noAnswer}
              </Notice>
            )}
          </section>
        ) : null}
      </div>

      <Panel title={m.ask.history} flush>
        {history.length === 0 ? (
          <p className={ui.hint} style={{ padding: '1rem 1.25rem' }}>
            {m.ask.noHistory}
          </p>
        ) : (
          <ul className={s.history}>
            {history.map((h) => (
              <li key={h.id}>
                <p className={s.hq} dir="auto">{h.question}</p>
                {h.found && h.text ? <p className={s.ha} dir="auto">{h.text}</p> : <p className={s.hnone}>{m.ask.notFound}</p>}
                <p className={ui.hint}>{f.relative(h.askedAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
