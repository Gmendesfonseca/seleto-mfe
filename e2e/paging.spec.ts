import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, openAs } from './helpers';
import { stubApi } from './stubApi';

test('load more adds the next page, keeps focus on it and then goes away', async ({
  context,
  page,
}) => {
  const requests = await stubApi(context, { gigs: 130 });
  await openAs(page, 'company', '/marketplace');
  const titles = page.getByRole('heading', { name: /^Gig \d+\.$/ });
  await expect(titles).toHaveCount(100);

  await page.getByRole('button', { name: 'Load more my gigs' }).click();

  await expect(titles).toHaveCount(130);
  await expect(page.getByRole('listitem').filter({ hasText: 'Gig 30.' })).toBeFocused();
  await expect(page.getByText('30 more my gigs loaded')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Load more my gigs' })).toHaveCount(0);
  expect(requests.map((r) => r.line)).toContain('GET /marketplace-api/gigs?mine=true&before=31');
  await expectNoHorizontalScroll(page);
});
