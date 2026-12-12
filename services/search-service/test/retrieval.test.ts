import { describe, expect, it } from 'vitest';
import { coverage, extractAnswer, relevant, stem, toTsQuery } from '../src/retrieval.js';

describe('retrieval', () => {
  it('builds an OR query and drops stopwords', () => {
    const q = toTsQuery('What did the lecturer explain about Federated Learning?')!;
    expect(q.terms).toEqual(['federated', 'learning']);
    expect(q.query).toBe('federated | learning');
  });
  it('handles Arabic clitics', () => {
    expect(stem('والطلاب')).toBe('طلاب');
    expect(stem('المعلمين')).toBe('معلم');
    expect(toTsQuery('ما هو التعلم الموحد؟')!.query).toBe('تعلم:* | موحد:*');
  });
  it('returns null for an empty question', () => expect(toTsQuery('the and of')).toBeNull());
  it('measures how much of the question a passage covers', () => {
    expect(coverage(['federated', 'learning'], 'federated learning trains shared model')).toBe(1);
    expect(coverage(['federated', 'learning'], 'tcp congestion window')).toBe(0);
  });
  it('keeps only passages that cover enough of the question (FR 10.5)', () => {
    const c = (terms: string) => ({ id: 1, minutesId: 'm', lectureTitle: 't', lectureDate: '2026-01-01', section: 'summary', text: terms, terms, rank: 0.1 });
    expect(relevant(['federated', 'learning', 'privacy'], [c('federated learning privacy'), c('tcp window')])).toHaveLength(1);
    expect(relevant(['quantum', 'chromodynamics'], [c('federated learning privacy')])).toHaveLength(0);
  });
  it('extracts the most relevant sentences', () => {
    const a = extractAnswer(['federated', 'averaging'], [{ text: 'TCP uses windows. The server combines updates with federated averaging. Lunch is at noon.' }]);
    expect(a).toBe('The server combines updates with federated averaging.');
  });
});
