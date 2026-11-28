// Usage: with both previews running (pnpm preview), run `node scripts/screenshots.mjs`.
import { chromium } from '@playwright/test';

const url = 'http://localhost:4173/vacancies/demo/ranking';
const browser = await chromium.launch();
for (const [name, width, height] of [
  ['ranking-1280', 1280, 900],
  ['ranking-375', 375, 812],
]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(url);
  await page.getByTestId('ranking-row').first().waitFor();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  if (overflow) throw new Error(`Horizontal overflow at ${width}px`);
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
