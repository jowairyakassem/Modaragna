import { describe, expect, it } from 'vitest';
import { minutesContent } from '@modaragna/contracts';
import { generateBuiltin } from '../src/builtin.js';
import { SAMPLE_TRANSCRIPTS } from '../src/samples.js';
import { normalizeArabic, tokens } from '../src/text.js';

describe('built-in minutes generator', () => {
  for (const [code, text] of Object.entries(SAMPLE_TRANSCRIPTS)) {
    it(`produces valid minutes with at least 5 quiz questions for ${code} (FR 9.2, 9.3)`, () => {
      const m = generateBuiltin(text);
      expect(minutesContent.safeParse(m).success).toBe(true);
      expect(m.quiz.length).toBeGreaterThanOrEqual(5);
      expect(m.keyConcepts.length).toBeGreaterThan(2);
      expect(m.actionItems.length).toBeGreaterThan(0);
      for (const q of m.quiz) expect(q.options[q.answerIndex]).toBeDefined();
    });
  }
  it('only uses sentences from the transcript in the summary', () => {
    const m = generateBuiltin(SAMPLE_TRANSCRIPTS.CSE471!);
    expect(SAMPLE_TRANSCRIPTS.CSE471!.replace(/\s+/g, ' ')).toContain(m.summary.split('. ')[0]!.slice(0, 40));
    expect(m.keyConcepts.join(' ').toLowerCase()).toContain('federated');
  });
  it('refuses a transcript that is too short', () => {
    expect(() => generateBuiltin('Hello.')).toThrow('transcript_too_short');
  });
});

describe('Arabic text helpers', () => {
  it('normalises alef, ya, ta marbuta and diacritics', () => {
    expect(normalizeArabic('إِسْتِرَاتِيجِيَّة')).toBe('استراتيجيه');
    expect(normalizeArabic('على')).toBe('علي');
  });
  it('drops stopwords in both languages', () => {
    expect(tokens('The model في البيانات')).toEqual(['model', 'البيانات']);
  });
});
