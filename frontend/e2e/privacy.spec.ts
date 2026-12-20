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
  const allRequests: string[] = [];
  const problems: string[] = [];
  page.on('request', (req: Request) => {
    const url = req.url();
    allRequests.push(url);
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== origin) foreignRequests.push(url);
  });
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Content Security Policy|Refused to/i.test(text)) problems.push(`CSP: ${text}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  return { foreignRequests, allRequests, problems };
}

test('loads a Signal database with zero cross-origin requests and no CSP violations', async ({ page, baseURL }) => {
  const watch = watchPage(page, baseURL!);

  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_DB);

  // Summary page shows KPIs computed by sql.js (WebAssembly) under the CSP.
  await expect(page.getByText('Total Messages')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('3100', { exact: true }).or(page.getByText('3,100', { exact: true })).first()).toBeVisible();

  // The analytics worker fetches the sql.js WASM itself; seeing it proves worker traffic is monitored.
  expect(watch.allRequests.some((u) => u.endsWith('.wasm'))).toBe(true);

  // Group chats: pick one group and check its stats.
  await page.getByRole('link', { name: 'Group Chats' }).click();
  await page.getByLabel('Select Group Chat').click();
  await page.getByRole('option', { name: /Synthetic Squad/ }).click();
  await expect(page.getByText('2,500', { exact: true }).or(page.getByText('2500', { exact: true })).first()).toBeVisible();
  await expect(page.getByText('Awards')).toBeVisible();

  // Period filter: a single year must reduce the count.
  await page.getByLabel('Period').click();
  await page.getByRole('option', { name: '2026' }).click();
  await expect(page.getByText('2,500', { exact: true })).toHaveCount(0);

  // Individual stats and 1:1 views.
  await page.getByRole('link', { name: 'Individual Stats' }).click();
  await page.getByLabel('Select User').click();
  await page.getByRole('option').first().click();
  await expect(page.getByText('Total Messages Sent')).toBeVisible();
  await page.getByRole('link', { name: '1:1 Stats' }).click();
  await expect(page.getByLabel('Select Conversation')).toBeVisible();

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

test('the analytics worker inherits the CSP and cannot reach other origins', async ({ page }) => {
  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_DB);
  await expect(page.getByText('Total Messages')).toBeVisible({ timeout: 30_000 });

  const worker = page.workers()[0];
  expect(worker, 'analytics worker running').toBeTruthy();
  expect(worker.url()).toMatch(/^blob:/);
  // A securitypolicyviolation event proves the CSP (not DNS or the network) stopped the request.
  const result = await worker.evaluate(
    () =>
      new Promise<string>((resolve) => {
        let violation: string | null = null;
        self.addEventListener('securitypolicyviolation', (e: SecurityPolicyViolationEvent) => {
          violation = `${e.effectiveDirective} ${e.blockedURI}`;
        });
        fetch('https://csp-canary.invalid/leak').then(
          () => resolve('allowed'),
          () => setTimeout(() => resolve(violation ? `blocked by CSP: ${violation}` : 'failed, but not by CSP'), 200),
        );
      }),
  );
  expect(result).toMatch(/^blocked by CSP: connect-src/);
});
