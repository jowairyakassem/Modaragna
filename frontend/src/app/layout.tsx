import type { Metadata, Viewport } from 'next';
import '@fontsource/readex-pro/300.css';
import '@fontsource/readex-pro/400.css';
import '@fontsource/readex-pro/500.css';
import '@fontsource/readex-pro/600.css';
import './globals.css';
import { getLocale } from '@/i18n/server';
import { I18nProvider } from '@/i18n/client';
import { cookies } from 'next/headers';
import { THEME_COOKIE, parseTheme } from '@/lib/theme';
import { ThemeProvider } from '@/components/theme/theme';

export const metadata: Metadata = {
  title: { default: 'Modaragna · مدرجنا', template: '%s · Modaragna' },
  description: 'Campus intelligence platform',
  icons: { icon: '/mark.png' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#13294b' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1524' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'} data-theme={theme === 'system' ? undefined : theme} suppressHydrationWarning>
      <body>
        <I18nProvider locale={locale}>
          <ThemeProvider initial={theme}>{children}</ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
