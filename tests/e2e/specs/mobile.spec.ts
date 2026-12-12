import { expect, test } from '@playwright/test';
import { ACCOUNTS, signIn } from './helpers';

test('on a phone the navigation folds into a menu and pages do not scroll sideways', async ({ page }) => {
  await signIn(page, ACCOUNTS.student);
  for (const p of ['/today', '/timetable', '/lectures', '/attendance/scan']) {
    await page.goto(p);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${p} scrolls sideways`).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('link', { name: 'Lectures' })).toBeVisible();
});
