import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { EMAIL, PASSWORD, expectNoHorizontalScroll, openAs, signIn } from './helpers';
import { stubApi } from './stubApi';

const SENT =
  'A link was sent to that address. It works for 24 hours. Sign-in keeps your current address until the link is opened and the change is confirmed.';
const CHANGED = 'Your email address was changed. Sign in with the new address.';
const CONFIRM = 'Confirm this email address';

const fill = async (page: Page, password: string) => {
  await page.getByLabel('New email address').fill('new@seleto.test');
  await page.getByLabel('Current password').fill(password);
};

/** Signs in against the stubbed API, then opens a tab that shares the session. */
async function twoTabs(context: BrowserContext, page: Page) {
  await page.goto('/marketplace');
  await signIn(page, 'company');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  const [copy] = await Promise.all([
    context.waitForEvent('page'),
    page.evaluate(() => window.open('/marketplace')),
  ]);
  await expect(copy.getByRole('button', { name: 'Sign out' })).toBeVisible();
  return copy;
}

test('asking for the change works by keyboard at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openAs(page, 'candidate', '/');
  await page.getByRole('link', { name: 'Change email address' }).press('Enter');
  await expect(page).toHaveURL(/\/account\/email$/);

  await fill(page, 'wrong-password');
  await page.getByLabel('Current password').press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That password is not correct');
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('New email address')).toHaveValue('new@seleto.test');
  await expectNoHorizontalScroll(page);
  const button = page.getByRole('button', { name: 'Send the confirmation link' });
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await page.getByLabel('Current password').fill(PASSWORD);
  await button.press('Enter');
  await expect(page.getByText(SENT)).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('the key leaves the address and the history, and nothing is sent until asked', async ({
  context,
  page,
}) => {
  const requests = await stubApi(context);
  const urls: { url: string; referer: Promise<string | null> }[] = [];
  const logged: string[] = [];
  page.on('request', (request) =>
    urls.push({ url: request.url(), referer: request.headerValue('referer') }),
  );
  page.on('console', (message) => logged.push(message.text()));

  await page.goto('/signin');
  await page.goto('/change-email/the-secret-key');
  await expect(page.getByRole('button', { name: CONFIRM })).toBeVisible();
  await expect(page).toHaveURL(/\/change-email$/);
  await page.waitForLoadState('networkidle');

  expect(requests.filter((request) => request.line.includes('confirm-email'))).toEqual([]);
  const [opened, ...loaded] = urls.slice(
    urls.findIndex((request) => request.url.endsWith('the-secret-key')),
  );
  expect(opened!.url).toContain('the-secret-key');
  expect(loaded.length).toBeGreaterThan(0);
  expect(loaded.filter((request) => request.url.includes('the-secret-key'))).toEqual([]);
  expect(await Promise.all(loaded.map((request) => request.referer))).toEqual(
    loaded.map(() => null),
  );
  expect(logged.filter((line) => line.includes('the-secret-key'))).toEqual([]);
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...sessionStorage }, { ...localStorage }, history.state, document.cookie]),
  );
  expect(kept).not.toContain('the-secret-key');

  await page.goBack();
  await expect(page).toHaveURL(/\/signin$/);
  await page.goForward();
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('This link does not work');
  await expect(page.getByRole('button', { name: CONFIRM })).toHaveCount(0);
});

test('a double click confirms once and ends a duplicated tab too', async ({ context, page }) => {
  await stubApi(context);
  const sent: unknown[] = [];
  await context.route('**/stub-api/auth/confirm-email', async (route) => {
    sent.push(route.request().postDataJSON());
    await new Promise((done) => setTimeout(done, 500));
    await route.fulfill({ status: 204 });
  });
  const copy = await twoTabs(context, page);

  await page.goto('/change-email/the-key');
  await page.getByRole('button', { name: CONFIRM }).dblclick();

  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByText(CHANGED)).toBeFocused();
  await expect(copy.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(sent).toEqual([{ secretKey: 'the-key' }]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('a wrong password does not sign out, and the request carries the session', async ({
  context,
  page,
}) => {
  const requests = await stubApi(context);
  await context.route('**/stub-api/users/user-1/email', (route) =>
    route.request().headers().authorization?.startsWith('Bearer ')
      ? route.fulfill({ status: 403, json: { message: 'Invalid password' } })
      : route.fulfill({ status: 401 }),
  );
  await page.goto('/account/email');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(EMAIL.company);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await fill(page, 'not-it');
  await page.getByRole('button', { name: 'Send the confirmation link' }).click();

  await expect(page.getByRole('alert')).toHaveText('That password is not correct');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  expect(requests.filter((request) => request.line.includes('/auth/logout'))).toEqual([]);
});

test('a bad key and a taken address explain themselves at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  for (const [key, message] of [
    ['used-or-expired', 'This link does not work'],
    ['fixture-taken-key', 'now used by another account'],
  ] as const) {
    await page.goto(`/change-email/${key}`);
    await page.getByRole('button', { name: CONFIRM }).press('Enter');
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.getByRole('alert')).toBeFocused();
    await expectNoHorizontalScroll(page);
    const back = page.getByRole('link', { name: 'Back to sign in' });
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('the good fixture key confirms and ends on sign-in', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openAs(page, 'company', '/');
  await page.goto('/change-email/fixture-good-key');
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: CONFIRM }).press('Enter');
  await expect(page.getByText(CHANGED)).toBeFocused();
  await expectNoHorizontalScroll(page);
});
