'use client';

import { useRouter } from 'next/navigation';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';

/** Switches language for this browser and remembers it on the account. */
export function useLocaleSwitch() {
  const { locale } = useI18n();
  const router = useRouter();
  return async () => {
    const next = locale === 'ar' ? 'en' : 'ar';
    document.cookie = `mod_locale=${next}; path=/; max-age=31536000; samesite=lax`;
    await api('/users/me', { method: 'PATCH', body: { locale: next } }).catch(() => undefined);
    router.refresh();
  };
}
