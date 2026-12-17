'use client';

import { ApiError } from '@/lib/api-client';
import { useI18n } from '@/i18n/client';
import { fill } from '@/lib/format';

/** Turns a service error into a sentence in the reader's language. */
export function useErrorText() {
  const { m } = useI18n();
  return (e: unknown): string => {
    if (e instanceof ApiError) {
      const d = (e.details ?? {}) as Record<string, unknown>;
      if (e.code === 'invalid_credentials' && typeof d.remaining === 'number')
        return fill(m.errors.invalid_credentials_remaining, { remaining: d.remaining });
      const key = e.code as keyof typeof m.errors;
      const text = m.errors[key];
      if (typeof text === 'string') return fill(text, { minutes: String(d.minutes ?? 15) });
      return e.message;
    }
    if (e instanceof TypeError) return m.errors.network;
    return m.errors.internal_error;
  };
}
