import 'server-only';
import { cookies } from 'next/headers';
import { makeFormat, type Locale } from '@/lib/format';
import { en, type Messages } from './en';
import { ar } from './ar';

export const LOCALE_COOKIE = 'mod_locale';

export async function getLocale(): Promise<Locale> {
  const v = (await cookies()).get(LOCALE_COOKIE)?.value;
  return v === 'ar' ? 'ar' : 'en';
}

export function messagesFor(locale: Locale): Messages {
  return locale === 'ar' ? ar : en;
}

export async function getI18n() {
  const locale = await getLocale();
  return { locale, m: messagesFor(locale), f: makeFormat(locale) };
}
