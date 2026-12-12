import { expect, test } from '@playwright/test';
import { ACCOUNTS, notice, signIn } from './helpers';

test('IT creates an account, which gets a set-password email, then deactivates it', async ({ page }) => {
  const email = `e2e.${Date.now()}@modaragna.edu`;
  await signIn(page, ACCOUNTS.it);
  await page.getByRole('button', { name: 'New user' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full name').fill('End To End');
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByLabel('Role').selectOption('instructor');
  await dialog.getByRole('button', { name: 'Create and send email' }).click();
  await expect(notice(page)).toContainText(`A set-password email was sent to ${email}`);

  await page.getByRole('button', { name: 'Deactivate account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate account' }).click();
  await expect(page.getByText('Reactivate account')).toBeVisible();
});

test('the audit log records refused access', async ({ page }) => {
  await signIn(page, ACCOUNTS.it);
  await page.goto('/audit?result=denied');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toContainText('Refused');
});

test('occupancy cameras cannot be placed in a classroom', async ({ page }) => {
  await signIn(page, ACCOUNTS.it);
  const { items } = await (await page.request.get('/api/campus/spaces?kind=teaching')).json();
  const res = await page.request.post('/api/campus/cameras', { data: { spaceId: items[0].id, label: 'NOPE', purpose: 'occupancy' } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error.code).toBe('purpose_not_allowed');
});
