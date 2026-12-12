import type { Metadata, Viewport } from 'next';
import '@fontsource/readex-pro/300.css';
import '@fontsource/readex-pro/400.css';
import '@fontsource/readex-pro/500.css';
import '@fontsource/readex-pro/600.css';
import './globals.css';
import { getLocale } from '@/i18n/server';
import { I18nProvider } from '@/i18n/client';

export const metadata: Metadata = {
  title: { default: 'Modaragna · مدرجنا', template: '%s · Modaragna' },
  description: 'Campus intelligence platform',
  icons: { icon: '/mark.png' },
};

export const viewport: Viewport = { themeColor: '#13294b', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <body>
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
