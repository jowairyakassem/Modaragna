import { RECORDING_FORMATS } from '@modaragna/contracts';

export type Format = (typeof RECORDING_FORMATS)[number];

export function formatFromName(name: string): Format | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return (RECORDING_FORMATS as readonly string[]).includes(ext) ? (ext as Format) : null;
}

/**
 * Checks the first bytes of the file so a renamed file of another type is refused (FR 8.2).
 * MP3: ID3 tag or MPEG frame sync. WAV: RIFF....WAVE. MP4/M4A: an ISO-BMFF 'ftyp' box.
 */
export function sniffFormat(head: Buffer): 'mp3' | 'wav' | 'iso' | null {
  if (head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (head.length >= 8 && head.toString('ascii', 4, 8) === 'ftyp') return 'iso';
  if (head.length >= 3 && head.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0) return 'mp3';
  return null;
}

export function matches(format: Format, sniffed: ReturnType<typeof sniffFormat>): boolean {
  if (!sniffed) return false;
  if (format === 'mp3') return sniffed === 'mp3';
  if (format === 'wav') return sniffed === 'wav';
  return sniffed === 'iso';
}

export const MIME: Record<Format, string> = { mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav', m4a: 'audio/mp4' };
