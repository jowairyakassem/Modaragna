import { hasArabic, normalizeArabic, sentences, tokens } from './text.js';

/** Arabic clitics: "والطلاب" and "الطلاب" should both match "طلاب". */
export function stem(token: string): string {
  if (!hasArabic(token)) return token;
  let t = token;
  for (const p of ['وال', 'بال', 'فال', 'كال', 'لل', 'ال']) if (t.startsWith(p) && t.length - p.length >= 3) { t = t.slice(p.length); break; }
  if (t.length > 4 && (t.endsWith('ين') || t.endsWith('ون') || t.endsWith('ات'))) t = t.slice(0, -2);
  return t;
}

export function terms(text: string): string[] {
  return tokens(text).map(stem).filter((t) => /^[\p{L}\p{N}-]+$/u.test(t) && t.length > 1);
}

/** An OR query: any term can match, ranking and coverage decide what is relevant. */
export function toTsQuery(question: string): { query: string; terms: string[] } | null {
  const ts = [...new Set(terms(question))].slice(0, 16);
  if (!ts.length) return null;
  return { query: ts.map((t) => (hasArabic(t) ? `${t}:*` : t)).join(' | '), terms: ts };
}

export type Candidate = { id: number; minutesId: string; lectureTitle: string; lectureDate: string | Date; section: string; text: string; terms: string; rank: number };

/** Share of the question's terms that appear in the passage (prefix match, so plurals and stems count). */
export function coverage(qTerms: string[], passageTerms: string): number {
  const words = passageTerms.split(' ');
  const hit = qTerms.filter((q) => words.some((w) => w === q || (q.length >= 4 && (w.startsWith(q) || q.startsWith(w)) && Math.min(w.length, q.length) >= 4)));
  return qTerms.length ? hit.length / qTerms.length : 0;
}

export const MIN_COVERAGE = 0.5;

export function relevant(qTerms: string[], cands: Candidate[]): (Candidate & { coverage: number })[] {
  return cands
    .map((c) => ({ ...c, coverage: coverage(qTerms, c.terms) }))
    .filter((c) => c.coverage >= MIN_COVERAGE || (qTerms.length >= 4 && c.coverage >= 0.4))
    .sort((a, b) => b.coverage - a.coverage || b.rank - a.rank);
}

/** Extractive answer: the sentences of the best passages that share the most terms with the question. */
export function extractAnswer(qTerms: string[], passages: { text: string }[], max = 3): string {
  const scored: { s: string; score: number; order: number }[] = [];
  let order = 0;
  for (const p of passages)
    for (const s of sentences(p.text).length ? sentences(p.text) : [p.text]) {
      scored.push({ s, score: coverage(qTerms, terms(s).join(' ')), order: order++ });
    }
  const best = scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .filter((x, i, arr) => arr.findIndex((y) => y.s === x.s) === i)
    .slice(0, max)
    .sort((a, b) => a.order - b.order);
  return best.map((b) => b.s).join(' ');
}

export function normalizedTerms(text: string): string {
  return terms(normalizeArabic(text)).join(' ');
}
