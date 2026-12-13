import { expect, test } from '@playwright/test';
import { ACCOUNTS, apiAs, useSession } from './helpers';

test('Ctrl+K finds a page and a course and opens them', async ({ page }) => {
  await useSession(page, ACCOUNTS.it);
  await page.goto('/users');
  await page.keyboard.press('Control+k');
  const box = page.getByPlaceholder('Search pages, rooms, courses, people…');
  await expect(box).toBeFocused();
  await box.fill('audit');
  await expect(page.getByRole('option', { name: /Audit log/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit$/);

  await page.keyboard.press('Control+k');
  await box.fill('ahmed');
  await expect(page.getByRole('option', { name: /Ahmed/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
});

test('the theme switch turns dark mode on, and it is remembered', async ({ page }) => {
  await useSession(page, ACCOUNTS.student);
  await page.goto('/settings');
  const group = page.getByRole('group', { name: 'Appearance' });
  await group.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a new alert pops up without reloading the page', async ({ page, request }) => {
  await useSession(page, ACCOUNTS.student);
  await page.goto('/today');
  // Let the page learn which alerts already exist (its first look is 2 seconds after loading).
  await page.waitForTimeout(3500);
  // The student's first class, read with the student's own session.
  const mine = await page.request.get('/api/timetable/sessions');
  const first = (await mine.json()).items[0];
  test.skip(!first, 'this student has no classes');
  // An administrator saves that class unchanged, which tells its students their timetable changed.
  await apiAs(request, ACCOUNTS.administrator);
  const res = await request.patch(`/api/timetable/sessions/${first.id}`, {
    data: { courseId: first.courseId, instructorId: first.instructorId, roomId: first.roomId, weekday: first.weekday, startTime: first.startTime, endTime: first.endTime },
  });
  expect(res.ok()).toBeTruthy();
  const region = page.getByRole('region', { name: 'New alerts' });
  await expect(region.getByText(`Timetable change: ${first.course.code}`)).toBeVisible({ timeout: 25_000 });
});
