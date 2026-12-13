'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { makeFormat, type Locale } from '@/lib/format';
import { en, type Messages } from './en';
import { ar } from './ar';

const Ctx = createContext<{ locale: Locale; m: Messages } | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => ({ locale, m: locale === 'ar' ? ar : en }), [locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  const f = useMemo(() => makeFormat(v.locale), [v.locale]);
  return { ...v, f };
}
