import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, openAs, signIn, signOut } from './helpers';

const MARKETPLACE = '/marketplace';

test('company posts a gig, a candidate bids, the company funds and releases, the candidate is paid', async ({
  page,
}) => {
  await openAs(page, 'company', MARKETPLACE);
  await expect(page.getByText('You have not posted a gig yet')).toBeVisible();

  await page.getByLabel('Title').fill('Landing page');
  await page.getByLabel('Description').fill('One page, responsive');
  await page.getByLabel('Budget (cents, BRL)').fill('100000');
  await page.getByRole('button', { name: 'Post gig' }).click();
  await expect(page.getByRole('heading', { name: 'Landing page' })).toBeVisible();
  await signOut(page);

  await signIn(page, 'candidate');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  const card = page.getByRole('listitem').filter({ hasText: 'Landing page' });
  await card.getByRole('link', { name: /View and bid/ }).click();
  await page.getByLabel('Your price (cents, BRL)').fill('90000');
  await page.getByLabel('Message (optional)').fill('I can start Monday');
  await page.getByRole('button', { name: 'Send bid' }).click();
  await expect(page.getByRole('status')).toContainText('pending');
  await signOut(page);

  await signIn(page, 'company');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await page.getByRole('link', { name: /Bids and payment/ }).click();
  await expect(page.getByText('I can start Monday')).toBeVisible();
  await page.getByRole('button', { name: /Accept bid/ }).click();

  const escrow = page.getByRole('region', { name: 'Escrow' });
  await expect(escrow).toContainText('pending');
  await escrow.getByRole('button', { name: 'Fund escrow' }).click();
  await expect(escrow.getByRole('status')).toContainText('payment provider');
  await expect(escrow.getByRole('button', { name: 'Release to candidate' })).toBeVisible();

  const ledger = page.getByRole('region', { name: 'Ledger balances' });
  await expect(ledger).toContainText('escrow:2');
  await expect(ledger).toContainText(/900,00/);

  await escrow.getByRole('button', { name: 'Release to candidate' }).click();
  await page.getByRole('button', { name: 'Confirm release' }).click();
  await expect(escrow).toContainText('released to the candidate');
  await expect(ledger.getByText('candidate_payable:fixture-candidate')).toBeVisible();
  await expect(ledger.locator('dd').last()).toContainText(/900,00/);
  await signOut(page);

  await signIn(page, 'candidate');
  await page.getByRole('link', { name: 'Marketplace' }).click();
  await page.getByRole('link', { name: /View payment/ }).click();
  await escrow.getByRole('button', { name: 'Collect payout' }).click();
  await expect(escrow).toContainText('Payout paid');
});

test("another company's gig is reported as not accessible", async ({ page }) => {
  await openAs(page, 'company', `${MARKETPLACE}/gigs/1`);
  await expect(page.getByRole('alert')).toContainText('You cannot open this gig');
});

for (const [name, width] of [
  ['375px', 375],
  ['1440px', 1440],
] as const) {
  test(`company and candidate views fit at ${name} without horizontal scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openAs(page, 'company', MARKETPLACE);
    await expect(page.getByRole('heading', { name: 'Post a gig' })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await signOut(page);
    await signIn(page, 'candidate');
    await page.getByRole('link', { name: 'Marketplace' }).click();
    await expect(page.getByRole('heading', { name: 'Open gigs', exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

test('the forms can be completed with the keyboard alone', async ({ page }) => {
  await openAs(page, 'company', MARKETPLACE);
  await page.getByLabel('Title').focus();
  await page.keyboard.type('Keyboard gig');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Typed without a mouse');
  await page.keyboard.press('Tab');
  await page.keyboard.type('5000');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Post gig' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Keyboard gig' })).toBeVisible();
});
