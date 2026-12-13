import type { MinutesContent } from '@modaragna/contracts';
import { hasArabic, sentences, STOPWORDS, tokens } from './text.js';

/**
 * Built-in minutes generator, used when no LLM key is configured. Fully extractive:
 * every sentence it shows comes from the transcript, so it cannot invent content.
 *  - summary: the highest-scoring sentences (term frequency), in their original order
 *  - key concepts: the most frequent meaningful terms and two-word phrases
 *  - action items: sentences that ask students to do something
 *  - quiz: fill-in-the-blank questions on key sentences, with the other concepts as distractors
 */
export function generateBuiltin(transcript: string): MinutesContent {
  const sents = sentences(transcript);
  if (sents.length < 3) throw new Error('transcript_too_short');

  const tf = new Map<string, number>();
  for (const w of tokens(transcript)) tf.set(w, (tf.get(w) ?? 0) + 1);

  const score = (s: string) => {
    const ts = tokens(s);
    if (!ts.length) return 0;
    return ts.reduce((a, w) => a + Math.log(1 + (tf.get(w) ?? 0)), 0) / Math.sqrt(ts.length);
  };
  const ranked = sents.map((s, i) => ({ s, i, score: score(s) })).sort((a, b) => b.score - a.score);
  const summaryCount = Math.min(7, Math.max(3, Math.round(sents.length / 8)));
  const summary = ranked
    .slice(0, summaryCount)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
    .join(' ');

  const keyConcepts = concepts(transcript, tf).slice(0, 8);

  const ACTION = /\b(should|must|need to|remember to|make sure|don't forget|homework|assignment|deadline|submit|read chapter|prepare|due)\b|يجب|لازم|واجب|تذكروا|ذاكروا|حلوا|سلموا|اقرأوا|اقروا|التسليم|الواجب|جهزوا/i;
  const actionItems = sents.filter((s) => ACTION.test(s)).slice(0, 8);

  const quiz = makeQuiz(sents, keyConcepts);
  return { summary, keyConcepts, actionItems, quiz };
}

function concepts(text: string, tf: Map<string, number>): string[] {
  // Two-word phrases that repeat are usually the lecture's terms ("gradient descent", "التعلم الموحد").
  const words = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const bigrams = new Map<string, number>();
  for (let i = 0; i < words.length - 1; i++) {
    const a = words[i]!;
    const b = words[i + 1]!;
    if (a.length < 3 || b.length < 3 || STOPWORDS.has(a.toLowerCase()) || STOPWORDS.has(b.toLowerCase())) continue;
    const k = `${a} ${b}`;
    bigrams.set(k, (bigrams.get(k) ?? 0) + 1);
  }
  const phrases = [...bigrams.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]).map(([k]) => normalizeCase(k));
  const singles = [...tf.entries()]
    .filter(([w, n]) => n >= 3 && w.length > 3)
    .sort((x, y) => y[1] - x[1])
    .map(([w]) => w)
    .filter((w) => !phrases.some((p) => p.toLowerCase().includes(w)));
  const out: string[] = [];
  for (const c of [...phrases, ...singles]) if (!out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c);
  return out;
}

function normalizeCase(s: string) {
  return hasArabic(s) ? s : s.toLowerCase();
}

function makeQuiz(sents: string[], keyConcepts: string[]): MinutesContent['quiz'] {
  const quiz: MinutesContent['quiz'] = [];
  const used = new Set<string>();
  const pool = keyConcepts.length >= 4 ? keyConcepts : [...keyConcepts, ...fallbackTerms(sents)].slice(0, 8);
  for (const concept of pool) {
    const re = new RegExp(`(^|[^\\p{L}])(${escape(concept)})(?=[^\\p{L}]|$)`, 'iu');
    const sentence = sents.find((s) => re.test(s) && !used.has(s) && s.length < 260);
    if (!sentence) continue;
    used.add(sentence);
    const distractors = pool.filter((c) => c.toLowerCase() !== concept.toLowerCase()).slice(0, 3);
    if (distractors.length < 2) continue;
    const options = rotate([concept, ...distractors], quiz.length);
    const ar = hasArabic(sentence);
    quiz.push({
      question: `${ar ? 'أكمل العبارة من المحاضرة:' : 'Complete the statement from the lecture:'} “${sentence.replace(re, '$1_____')}”`,
      options,
      answerIndex: options.indexOf(concept),
    });
    if (quiz.length >= 6) break;
  }
  // Top up with "which term was discussed" questions so there are always at least 5 (FR 9.3).
  let i = 0;
  while (quiz.length < 5 && pool.length >= 3) {
    const concept = pool[i % pool.length]!;
    const sentence = sents.find((s) => s.toLowerCase().includes(concept.toLowerCase())) ?? sents[i % sents.length]!;
    const options = rotate([concept, ...pool.filter((c) => c !== concept).slice(0, 3)], i);
    quiz.push({
      question: `${hasArabic(sentence) ? 'أي مصطلح شُرح في هذا الجزء:' : 'Which term does this part of the lecture explain:'} “${sentence.slice(0, 180)}”`,
      options,
      answerIndex: options.indexOf(concept),
    });
    i++;
    if (i > 20) break;
  }
  if (quiz.length < 5) throw new Error('not_enough_content_for_quiz');
  return quiz;
}

function fallbackTerms(sents: string[]): string[] {
  const tf = new Map<string, number>();
  for (const w of tokens(sents.join(' '))) tf.set(w, (tf.get(w) ?? 0) + 1);
  return [...tf.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 8);
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rotate = <T>(a: T[], n: number) => a.map((_, i) => a[(i + n) % a.length]!);
