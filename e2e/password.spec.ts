import { expect, test, type Page } from '@playwright/test';
import { EMAIL, PASSWORD, expectNoHorizontalScroll, openAs } from './helpers';
import { stubApi } from './stubApi';

const GOOD_KEY = 'fixture-good-key';
const SENT = 'If that address has an account, a link is on its way. It works for one hour.';
const CHANGED = 'Your password was changed. Sign in with the new one.';

const fill = async (page: Page, password: string) => {
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Confirm the new password').fill(password);
};

test('asking for a link works by keyboard and says the same for any address', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  for (const email of [EMAIL.company, 'nobody@seleto.test']) {
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Forgot your password?' }).press('Enter');
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Email').press('Enter');
    await expect(page.getByRole('status')).toHaveText(SENT);
    await expect(page.getByText(SENT)).toBeFocused();
    await expectNoHorizontalScroll(page);
  }
});

test('the key leaves the address and the history, and no request repeats it', async ({ page }) => {
  const requests: { url: string; referer: Promise<string | null> }[] = [];
  const logged: string[] = [];
  page.on('request', (request) =>
    requests.push({ url: request.url(), referer: request.headerValue('referer') }),
  );
  page.on('console', (message) => logged.push(message.text()));

  await page.goto('/signin');
  await page.goto(`/reset-password/${GOOD_KEY}`);
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/reset-password$/);

  const [opened, ...loaded] = requests.slice(
    requests.findIndex((request) => request.url.endsWith(GOOD_KEY)),
  );
  expect(opened!.url).toContain(GOOD_KEY);
  expect(loaded.length).toBeGreaterThan(0);
  expect(loaded.filter((request) => request.url.includes(GOOD_KEY))).toEqual([]);
  expect(await Promise.all(loaded.map((request) => request.referer))).toEqual(
    loaded.map(() => null),
  );
  expect(logged.filter((line) => line.includes(GOOD_KEY))).toEqual([]);
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...sessionStorage }, { ...localStorage }, history.state, document.cookie]),
  );
  expect(kept).not.toContain(GOOD_KEY);

  await page.goBack();
  await expect(page).toHaveURL(/\/signin$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/reset-password$/);

  await page.reload();
  await expect(page.getByRole('alert')).toContainText('This link does not work');
  await expect(page.getByRole('alert')).toBeFocused();
});

test('a bad key explains itself and leads to a new request', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/reset-password/used-or-expired');

  await expect(page.getByRole('alert')).toContainText('This link does not work');
  await expect(page.getByRole('alert')).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.getByRole('link', { name: 'Ask for a new link' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
});

test('changing the password works by keyboard and ends on sign-in', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`/reset-password/${GOOD_KEY}`);

  await page.getByLabel('New password', { exact: true }).fill('short');
  await page.getByLabel('New password', { exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Use at least 8 characters');
  await expect(page.getByRole('alert')).toBeFocused();
  await expectNoHorizontalScroll(page);

  await fill(page, 'a-long-password');
  await page.getByLabel('Show passwords').press('Space');
  await expect(page.getByLabel('Confirm the new password')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Change password' }).press('Enter');

  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByText(CHANGED)).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('a double click changes it once and ends a duplicated tab too', async ({ context, page }) => {
  const requests = await stubApi(context);
  const sent: unknown[] = [];
  await context.route('**/stub-api/auth/password', (route) => route.fulfill({ status: 204 }));
  await context.route('**/stub-api/auth/reset-password', async (route) => {
    sent.push(route.request().postDataJSON());
    await new Promise((done) => setTimeout(done, 500));
    await route.fulfill({ status: 200 });
  });

  await page.goto('/marketplace');
  await page.getByLabel('Email').fill(EMAIL.company);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const [copy] = await Promise.all([
    context.waitForEvent('page'),
    page.evaluate(() => window.open('/marketplace')),
  ]);
  await expect(copy.getByRole('button', { name: 'Sign out' })).toBeVisible();

  await page.goto('/reset-password/the-key');
  await fill(page, 'a-long-password');
  await page.getByRole('button', { name: 'Change password' }).dblclick();

  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(copy.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(sent).toEqual([{ secretKey: 'the-key', newPassword: 'a-long-password' }]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  expect(requests.some((request) => request.line.includes('the-key'))).toBe(false);
});

test('both pages open signed in', async ({ page }) => {
  await openAs(page, 'company', '/');
  await page.goto('/forgot-password');
  await expect(page.getByRole('button', { name: 'Send the link' })).toBeVisible();
  await page.goto(`/reset-password/${GOOD_KEY}`);
  await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible();
});
