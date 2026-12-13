import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ACCOUNTS, useSession } from './helpers';

const pages: [string, string[]][] = [
  [ACCOUNTS.student, ['/today', '/timetable', '/lectures', '/attendance', '/attendance/scan', '/ask']],
  [ACCOUNTS.instructor, ['/teaching', '/lectures']],
  [ACCOUNTS.facility, ['/twin', '/energy', '/reports']],
  [ACCOUNTS.it, ['/users', '/courses', '/campus', '/campus/cameras', '/audit', '/notifications', '/settings']],
];

test('the login page has no serious accessibility problems', async ({ page }) => {
  await page.goto('/login');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});

for (const [email, paths] of pages) {
  for (const locale of ['en', 'ar'] as const) {
    test(`${email.split('@')[0]} pages in ${locale} have no serious accessibility problems`, async ({ page }) => {
      await useSession(page, email, locale);
      const problems: string[] = [];
      for (const p of paths) {
        await page.goto(p);
        await page.waitForLoadState('networkidle');
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).exclude('nextjs-portal').analyze();
        for (const v of r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical'))
          problems.push(`${p} ${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
      }
      expect(problems).toEqual([]);
    });
  }
}

for (const [email, paths] of pages) {
  test(`${email.split('@')[0]} pages in dark mode have no serious accessibility problems`, async ({ page }) => {
    await useSession(page, email, 'en');
    await page.context().addCookies([{ name: 'mod_theme', value: 'dark', url: process.env.BASE_URL ?? 'http://localhost:3000' }]);
    const problems: string[] = [];
    for (const p of paths) {
      await page.goto(p);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      // Let draw-in and fade animations finish so contrast is measured on the final colours.
      await page.waitForTimeout(1000);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).exclude('nextjs-portal').analyze();
      for (const v of r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical'))
        problems.push(`${p} ${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
    }
    expect(problems).toEqual([]);
  });
}

test('the login page in dark mode has no serious accessibility problems', async ({ page }) => {
  await page.context().addCookies([{ name: 'mod_theme', value: 'dark', url: process.env.BASE_URL ?? 'http://localhost:3000' }]);
  await page.goto('/login');
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});
