/** Face matching: compares detected face embeddings with the enrolled students' portal photos. */
export const MATCH_THRESHOLD = 0.8;
/** The best match must beat the second best by this margin, so look-alikes are not confused. */
export const MATCH_MARGIN = 0.05;

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function matchFace(embedding: number[], roster: { studentId: string; signature: number[] }[]): string | null {
  let best: { id: string; s: number } | null = null;
  let second = -1;
  for (const r of roster) {
    const s = cosine(embedding, r.signature);
    if (!best || s > best.s) {
      if (best) second = best.s;
      best = { id: r.studentId, s };
    } else if (s > second) second = s;
  }
  if (!best || best.s < MATCH_THRESHOLD || best.s - second < MATCH_MARGIN) return null;
  return best.id;
}
