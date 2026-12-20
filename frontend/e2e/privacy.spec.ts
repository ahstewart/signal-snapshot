import { test, expect, Page, Request } from '@playwright/test';
import { FIXTURE_DB } from './global-setup';

/**
 * Privacy regression test: the app's core promise is that no data leaves the browser.
 * Loads a synthetic Signal DB and fails if ANY request goes to a different origin, or if the
 * Content-Security-Policy blocks something (which would mean code tried to do it).
 */
function watchPage(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const foreignRequests: string[] = [];
  const problems: string[] = [];
  page.on('request', (req: Request) => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) foreignRequests.push(url);
  });
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Content Security Policy|Refused to/i.test(text)) problems.push(`CSP: ${text}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  return { foreignRequests, problems };
}

test('loads a Signal database with zero cross-origin requests and no CSP violations', async ({ page, baseURL }) => {
  const watch = watchPage(page, baseURL!);

  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_DB);

  // Summary page shows KPIs computed by sql.js (WebAssembly) under the CSP.
  await expect(page.getByText('Total Messages')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('3100', { exact: true }).or(page.getByText('3,100', { exact: true })).first()).toBeVisible();

  // Exercise the other live views too.
  for (const route of ['groupchats', 'individual', 'oneonones']) {
    await page.goto(`/#/app/${route}`);
    await page.waitForTimeout(500);
  }

  expect(watch.foreignRequests, 'cross-origin requests').toEqual([]);
  expect(watch.problems, 'CSP violations / page errors').toEqual([]);
});

test('index.html declares a strict Content-Security-Policy', async ({ page }) => {
  await page.goto('/');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("default-src 'self'");
  expect(csp).not.toMatch(/https?:\/\//);
});
