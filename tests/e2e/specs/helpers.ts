import { expect, type Page, type APIRequestContext } from '@playwright/test';

export const PASSWORD = process.env.DEMO_PASSWORD ?? 'Modaragna-2026';
export const ACCOUNTS = {
  student: 'ahmed.ali@modaragna.edu',
  instructor: 'hana.mostafa@modaragna.edu',
  administrator: 'admin@modaragna.edu',
  facility: 'facility@modaragna.edu',
  it: 'it@modaragna.edu',
} as const;

export async function signIn(page: Page, email: string, locale: 'en' | 'ar' = 'en') {
  await page.context().addCookies([{ name: 'mod_locale', value: locale, url: process.env.BASE_URL ?? 'http://localhost:3000' }]);
  await page.goto('/login');
  await page.getByLabel(locale === 'ar' ? 'البريد الجامعي' : 'University email').fill(email);
  await page.getByLabel(locale === 'ar' ? 'كلمة المرور' : 'Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: locale === 'ar' ? 'تسجيل الدخول' : 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  // The sign-in lands on / and then moves to the role's home page; wait for that so the next navigation does not race it.
  await page.waitForURL((u) => u.pathname !== '/' && !u.pathname.startsWith('/login'));
  if (locale === 'ar') {
    // Signing in applies the account's saved language; switch this browser only, without changing the account.
    await page.context().addCookies([{ name: 'mod_locale', value: 'ar', url: process.env.BASE_URL ?? 'http://localhost:3000' }]);
    await page.reload();
  }
}

type State = Awaited<ReturnType<import('@playwright/test').BrowserContext['storageState']>>;
const sessions = new Map<string, State>();

/**
 * Signs in once per account and reuses the session, so long suites stay under the
 * sign-in rate limit (20 a minute from one address).
 */
export async function useSession(page: Page, email: string, locale: 'en' | 'ar' = 'en') {
  const saved = sessions.get(email);
  if (!saved) {
    await signIn(page, email);
    sessions.set(email, await page.context().storageState());
  } else {
    await page.context().addCookies(saved.cookies);
  }
  await page.context().addCookies([{ name: 'mod_locale', value: locale, url: process.env.BASE_URL ?? 'http://localhost:3000' }]);
}

/** Status and error messages on the page, leaving out Next.js's hidden route announcer. */
export const notice = (page: Page) => page.locator('main').locator('[role="status"], [role="alert"]');

/** Signs in through the API and returns the request context carrying the session cookie. */
export async function apiAs(request: APIRequestContext, email: string) {
  const res = await request.post('/api/users/auth/login', { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  return request;
}
