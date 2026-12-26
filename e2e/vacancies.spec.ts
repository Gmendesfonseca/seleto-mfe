import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, openAs, signIn } from './helpers';

test('a company chooses a vacancy from the paged list and the URL keeps the choice', async ({
  page,
}) => {
  await openAs(page, 'company', '/');
  await page.getByRole('link', { name: 'Vacancies', exact: true }).click();
  const list = page.getByRole('list', { name: 'Your vacancies' });
  await expect(list.getByRole('listitem')).toHaveCount(10);
  await expectNoHorizontalScroll(page);

  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/\/vacancies\?page=2$/);
  await expect(page.getByRole('heading', { name: 'Your vacancies' })).toBeFocused();
  await page.getByRole('link', { name: 'Recruiter published' }).click();

  await expect(page).toHaveURL(/\/vacancies\/fixture-vacancy-11\/ranking$/);
  await expect(page.getByRole('heading', { name: 'Candidate ranking' })).toBeVisible();
  await expect(page.getByText('No candidates have been matched')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('link', { name: 'Choose another vacancy' })).toBeVisible();
});

test('a vacancy the company cannot open is reported', async ({ page }) => {
  await page.goto('/vacancies/not-mine/ranking');
  await signIn(page, 'company');
  await expect(page.getByRole('alert')).toContainText('This vacancy is not available');
});
