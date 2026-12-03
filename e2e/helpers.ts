import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'fixture-password';
export const EMAIL = { company: 'company@seleto.test', candidate: 'candidate@seleto.test' };

export async function signIn(page: Page, role: keyof typeof EMAIL) {
  await page.getByLabel('Email').fill(EMAIL[role]);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Opens `route`, which redirects to the sign-in page, signs in and lands back on `route`. */
export async function openAs(page: Page, role: keyof typeof EMAIL, route: string) {
  await page.goto(route);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await signIn(page, role);
  await expect(page).toHaveURL(new RegExp(`${route}$`));
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
}
