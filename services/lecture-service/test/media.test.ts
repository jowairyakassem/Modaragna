import { describe, expect, it } from 'vitest';
import { formatFromName, matches, sniffFormat } from '../src/media.js';

describe('recording format checks (FR 8.2)', () => {
  it('accepts only MP3, MP4, WAV and M4A by name', () => {
    expect(formatFromName('Lecture 1.MP4')).toBe('mp4');
    expect(formatFromName('notes.pdf')).toBeNull();
    expect(formatFromName('noextension')).toBeNull();
  });
  it('recognises real file signatures', () => {
    expect(sniffFormat(Buffer.from('RIFF\0\0\0\0WAVEfmt '))).toBe('wav');
    expect(sniffFormat(Buffer.from('\0\0\0\x18ftypmp42'))).toBe('iso');
    expect(sniffFormat(Buffer.from('ID3\x04\0'))).toBe('mp3');
    expect(sniffFormat(Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe('mp3');
    expect(sniffFormat(Buffer.from('%PDF-1.7'))).toBeNull();
  });
  it('refuses a renamed file', () => {
    expect(matches('mp4', sniffFormat(Buffer.from('%PDF-1.7')))).toBe(false);
    expect(matches('m4a', 'iso')).toBe(true);
    expect(matches('wav', 'mp3')).toBe(false);
  });
});
