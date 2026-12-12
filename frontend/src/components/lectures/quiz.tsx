'use client';

import { useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { fill } from '@/lib/format';
import { Button } from '@/components/ui';
import s from './quiz.module.css';

export function Quiz({ questions }: { questions: { question: string; options: string[]; answerIndex: number }[] }) {
  const { m } = useI18n();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState(false);
  const correct = questions.filter((q, i) => answers[i] === q.answerIndex).length;
  return (
    <div className={s.quiz}>
      <ol className={s.list}>
        {questions.map((q, i) => (
          <li key={i}>
            <fieldset className={s.q}>
              <legend>
                {i + 1}. {q.question}
              </legend>
              <div className={s.options}>
                {q.options.map((o, j) => {
                  const state = checked ? (j === q.answerIndex ? 'right' : answers[i] === j ? 'wrong' : undefined) : undefined;
                  return (
                    <label key={j} className={s.option} data-state={state}>
                      <input type="radio" name={`q${i}`} checked={answers[i] === j} disabled={checked} onChange={() => setAnswers({ ...answers, [i]: j })} />
                      <span>{o}</span>
                      {state === 'right' ? <CheckCircle2 size={16} aria-label={m.lectures.correct} /> : state === 'wrong' ? <XCircle size={16} aria-hidden /> : null}
                    </label>
                  );
                })}
              </div>
              {checked && answers[i] !== q.answerIndex ? <p className={s.feedback}>{fill(m.lectures.wrong, { answer: q.options[q.answerIndex] ?? '' })}</p> : null}
            </fieldset>
          </li>
        ))}
      </ol>
      <div className={s.foot}>
        {checked ? (
          <>
            <strong role="status">{fill(m.lectures.score, { correct, total: questions.length })}</strong>
            <Button
              onClick={() => {
                setAnswers({});
                setChecked(false);
              }}
            >
              {m.lectures.reset}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setChecked(true)} disabled={Object.keys(answers).length === 0}>
            {m.lectures.check}
          </Button>
        )}
      </div>
    </div>
  );
}
