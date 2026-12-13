import { describe, expect, it } from 'vitest';
import { render } from '../src/messages.js';

describe('notification text', () => {
  it('fills placeholders in English', () => {
    expect(render('en', 'camera_offline.title', { camera: 'Library A' })).toBe('Camera offline: Library A');
  });

  it('writes the same notification in Arabic', () => {
    expect(render('ar', 'minutes_ready.title', { lecture: 'Intro' })).toBe('المحضر جاهز: Intro');
  });

  it('translates nested action and day keys', () => {
    expect(render('en', 'energy_recommendation.body', { action: 'energy.reduce', current: 12, predicted: 9 })).toMatch(/^Reduce cooling and lighting\./);
    expect(render('ar', 'timetable_change.body', { course: 'CSE331', room: 'E101', day: 'sun', start: '10:00', end: '11:30' })).toContain('الأحد');
  });

  it('falls back to English for an unknown locale and to the key when unknown', () => {
    expect(render('fr', 'minutes_failed.title', { lecture: 'X' })).toBe('Processing failed: X');
    expect(render('en', 'no.such.key')).toBe('no.such.key');
  });
});
