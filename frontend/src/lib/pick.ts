import type { Locale } from './format';

/** The Arabic name when reading in Arabic and one exists, otherwise the English one. */
export function pick(locale: Locale, en: string, ar?: string | null) {
  return locale === 'ar' && ar ? ar : en;
}
