import { expect, test } from '@playwright/test';
import { openAs, signIn, signOut } from './helpers';

test('a wrong password is announced and the user stays on the sign-in page', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('company@seleto.test');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('The email or password is incorrect');
  await expect(alert).toBeFocused();
  await expect(page).toHaveURL(/\/signin$/);
});

test('the access token never reaches storage and the session survives a reload', async ({
  page,
}) => {
  await openAs(page, 'company', '/');

  const stored = await page.evaluate(() => ({
    session: Object.fromEntries(Object.entries(sessionStorage)),
    local: Object.keys(localStorage),
    cookie: document.cookie,
  }));
  expect(Object.keys(stored.session)).toEqual(['seleto.auth.refreshToken']);
  expect(stored.session['seleto.auth.refreshToken']).toMatch(/^fixture-refresh:/);
  expect(stored.local).toEqual([]);
  expect(stored.cookie).toBe('');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('signing out clears the refresh token and protects the routes again', async ({ page }) => {
  await openAs(page, 'company', '/');
  await signOut(page);

  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  await page.goto('/marketplace');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('the navigation follows the role from the token', async ({ page }) => {
  await openAs(page, 'candidate', '/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Marketplace' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Vacancy ranking' })).toHaveCount(0);

  await page.goto('/vacancies/demo/ranking');
  await expect(page.getByRole('alert')).toContainText('Not available for your account');
});

test('host, ranking and marketplace share one auth instance', async ({ page }) => {
  await openAs(page, 'company', '/vacancies/demo/ranking');
  await expect(page.getByTestId('ranking-row')).toHaveCount(5);

  // Client-side navigation keeps the page, so both remotes end up in the same shared scope.
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await expect(page.getByRole('heading', { name: 'Marketplace: your gigs' })).toBeVisible();

  // Each copy of the auth module bumps this counter when it is evaluated. The marketplace only
  // renders a company view because it read the session the host created.
  expect(await page.evaluate(() => window.__SELETO_AUTH_EVALUATIONS__)).toBe(1);
});

test('signing in as another role switches what the marketplace remote renders', async ({
  page,
}) => {
  await openAs(page, 'candidate', '/marketplace');
  await expect(page.getByRole('heading', { name: 'Marketplace: open gigs' })).toBeVisible();
  await signOut(page);
  await signIn(page, 'company');
  await expect(page.getByRole('heading', { name: 'Recruiter dashboard' })).toBeVisible();
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await expect(page.getByRole('heading', { name: 'Marketplace: your gigs' })).toBeVisible();
});

declare global {
  interface Window {
    __SELETO_AUTH_EVALUATIONS__?: number;
  }
}
