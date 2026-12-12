'use client';

import { useRouter } from 'next/navigation';
import { useI18n } from '@/i18n/client';
import { Button } from '@/components/ui';

export function LocaleLink() {
  const { m, locale } = useI18n();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="small"
      lang={locale === 'ar' ? 'en' : 'ar'}
      aria-label={m.nav.languageLabel}
      onClick={() => {
        document.cookie = `mod_locale=${locale === 'ar' ? 'en' : 'ar'}; path=/; max-age=31536000; samesite=lax`;
        router.refresh();
      }}
    >
      {m.nav.language}
    </Button>
  );
}
