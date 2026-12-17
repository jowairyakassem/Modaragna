import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { QR_GRACE_SECONDS, QR_ROTATION_SECONDS } from '@modaragna/contracts';

/** Rotating QR codes: a new code every 30 seconds, derived from a per-occurrence secret. */
export const newSecret = () => randomBytes(24).toString('base64url');
export const windowOf = (t = Date.now()) => Math.floor(t / (QR_ROTATION_SECONDS * 1000));

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function mac(secret: string, occurrenceId: string, w: number): string {
  const d = createHmac('sha256', secret).update(`${occurrenceId}:${w}`).digest();
  let out = '';
  for (let i = 0; i < 10; i++) out += ALPHABET[d[i]! % ALPHABET.length];
  return out;
}

/** The full code in the QR link, and a 6-character code for typing it in by hand. */
export function codeFor(secret: string, occurrenceId: string, t = Date.now()) {
  const w = windowOf(t);
  const m = mac(secret, occurrenceId, w);
  return { code: `${w}.${m}`, short: m.slice(0, 6), window: w, expiresAt: new Date((w + 1) * QR_ROTATION_SECONDS * 1000) };
}

export type CodeCheck = 'valid' | 'expired' | 'invalid';
const GRACE_WINDOWS = Math.ceil(QR_GRACE_SECONDS / QR_ROTATION_SECONDS);

/** Accepts the full code ("window.mac") or the 6-character short code. */
export function checkCode(secret: string, occurrenceId: string, submitted: string, t = Date.now()): CodeCheck {
  const now = windowOf(t);
  const s = submitted.trim().toUpperCase();
  const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  if (s.includes('.')) {
    const [wRaw, m] = s.split('.');
    const w = Number(wRaw);
    if (!Number.isInteger(w) || !m || w > now + 1) return 'invalid';
    if (!eq(m, mac(secret, occurrenceId, w))) return 'invalid';
    return now - w <= GRACE_WINDOWS ? 'valid' : 'expired';
  }
  if (s.length !== 6) return 'invalid';
  for (let w = now; w >= now - GRACE_WINDOWS; w--) if (eq(s, mac(secret, occurrenceId, w).slice(0, 6))) return 'valid';
  // Recognise a code from the last 10 minutes as expired rather than invalid, so the message is helpful.
  for (let w = now - GRACE_WINDOWS - 1; w >= now - 20; w--) if (eq(s, mac(secret, occurrenceId, w).slice(0, 6))) return 'expired';
  return 'invalid';
}
