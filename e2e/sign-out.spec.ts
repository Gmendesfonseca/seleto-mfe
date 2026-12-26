import { expect, test } from '@playwright/test';
import { openAs, signOut } from './helpers';
import { stubApi } from './stubApi';

test('signing out with an expired access token still ends the server session', async ({
  context,
  page,
}) => {
  const requests = await stubApi(context, { accessTtl: -60 });
  await openAs(page, 'company', '/');

  await signOut(page);

  await expect
    .poll(() => requests.map((r) => r.line))
    .toEqual(expect.arrayContaining(['POST /stub-api/auth/refresh', 'POST /stub-api/auth/logout']));
  const logout = requests.find((r) => r.line === 'POST /stub-api/auth/logout')!;
  const claims = JSON.parse(
    Buffer.from(logout.authorization.split('.')[1]!, 'base64url').toString(),
  ) as { exp: number };
  expect(claims.exp * 1000).toBeGreaterThan(Date.now());
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('signing out in one tab ends a duplicated tab of the same session', async ({ page }) => {
  await openAs(page, 'company', '/');
  // A tab opened by the page starts with a copy of its sessionStorage, as a duplicated one does.
  const [copy] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => open('/'))]);
  await expect(copy.getByRole('button', { name: 'Sign out' })).toBeVisible();

  await signOut(page);

  await expect(copy.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await copy.evaluate(() => sessionStorage.length)).toBe(0);
});
