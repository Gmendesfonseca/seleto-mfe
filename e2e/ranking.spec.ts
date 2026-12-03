import { expect, test } from '@playwright/test';
import { openAs } from './helpers';

const ROUTE = '/vacancies/demo/ranking';

// react-dom announces itself to this hook once per copy evaluated on the page.
const countReactDomCopies = `
  window.__reactDomInjections = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject() { return ++window.__reactDomInjections; },
    onCommitFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
`;

test('renders the remote ranking in score order inside the host shell', async ({ page }) => {
  await openAs(page, 'company', ROUTE);

  await expect(page.getByRole('banner')).toContainText('Seleto');
  await expect(page.getByRole('heading', { name: 'Candidate ranking' })).toBeVisible();

  const rows = page.getByTestId('ranking-row');
  await expect(rows).toHaveCount(5);
  const names = await rows.getByRole('heading').allTextContents();
  expect(names).toEqual(['Ana Souza', 'Diego Alves', 'Bruno Lima', 'Carla Mota', 'Elisa Prado']);

  const scores = await rows
    .getByRole('progressbar', { name: 'Match score' })
    .evaluateAll((els) => els.map((el) => (el as HTMLProgressElement).value));
  expect(scores).toEqual([73.32, 60.59, 58.77, 52.41, 42.41]);
});

test('host and remote share one React instance', async ({ page }) => {
  await page.addInitScript(countReactDomCopies);
  const remoteScripts: string[] = [];
  page.on('response', (response) => {
    if (response.url().startsWith('http://localhost:3001/') && response.url().endsWith('.js')) {
      remoteScripts.push(response.url());
    }
  });

  await openAs(page, 'company', ROUTE);
  await expect(page.getByTestId('ranking-row')).toHaveCount(5);

  // A hook inside the remote (useState behind the sort toggle) works with the host's renderer,
  // which fails with "Invalid hook call" when two React copies are loaded.
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.getByRole('button', { name: 'Highest score first' }).click();
  await expect(page.getByRole('button', { name: 'Lowest score first' })).toBeVisible();
  await expect(page.getByTestId('ranking-row').first().getByRole('heading')).toHaveText(
    'Elisa Prado',
  );
  expect(errors).toEqual([]);

  expect(await page.evaluate(() => (window as any).__reactDomInjections)).toBe(1);

  // The remote must not have downloaded a fallback copy of react-dom (it references the devtools hook).
  for (const url of remoteScripts) {
    const body = await (await page.request.get(url)).text();
    expect(body, url).not.toContain('__REACT_DEVTOOLS_GLOBAL_HOOK__');
  }
});

test('shows the error boundary when the remote is down', async ({ page }) => {
  await page.route('http://localhost:3001/**', (route) => route.abort());
  await openAs(page, 'company', ROUTE);
  await expect(page.getByRole('alert')).toContainText('The ranking module is unavailable');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});
