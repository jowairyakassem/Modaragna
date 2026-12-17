import { expect, request as newRequest, test } from '@playwright/test';
import { ACCOUNTS, PASSWORD, notice, signIn } from './helpers';

test('an instructor opens attendance and a student checks in with the typed code', async ({ page, baseURL }) => {
  // Instructor side through the API: open the first session that uses QR codes.
  const teacher = await newRequest.newContext({ baseURL });
  expect((await teacher.post('/api/users/auth/login', { data: { email: ACCOUNTS.instructor, password: PASSWORD } })).ok()).toBeTruthy();
  const { sessions } = await (await teacher.get('/api/attendance/teaching')).json();
  let occurrenceId: string | null = null;
  for (const s of sessions as { id: string }[]) {
    const { occurrence } = await (await teacher.post(`/api/attendance/sessions/${s.id}/open`)).json();
    if (occurrence.method === 'qr_code') {
      occurrenceId = occurrence.id;
      break;
    }
  }
  test.skip(!occurrenceId, 'The demo instructor has no session in a room without an attendance camera.');
  const { short } = await (await teacher.get(`/api/attendance/occurrences/${occurrenceId}/qr`)).json();
  expect(short).toMatch(/^[A-Z0-9]{6}$/);

  // Student side in the browser.
  await signIn(page, ACCOUNTS.student);
  await page.goto('/attendance/scan');
  const cls = page.getByLabel('Class');
  if (await cls.count()) await cls.selectOption(occurrenceId!);
  await page.getByLabel('Code').fill(short);
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(notice(page)).toContainText(/You are marked present|already/);

  // The roster shows the student as present.
  const roster = await (await teacher.get(`/api/attendance/occurrences/${occurrenceId}`)).json();
  expect(JSON.stringify(roster)).toContain('present');
  await teacher.post(`/api/attendance/occurrences/${occurrenceId}/close`);
  await teacher.dispose();
});

test('a wrong code is refused with a clear reason', async ({ page }) => {
  await signIn(page, ACCOUNTS.student);
  await page.goto('/attendance/scan?o=00000000-0000-4000-8000-000000000000&c=ZZZZZZ');
  await expect(notice(page)).toContainText(/not valid|expired|different class/);
});
