import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURE_DB, FIXTURE_EXPORT, FIXTURE_EXPORT_DIR } from './global-setup';

// Global errors are shown once, by AppLayout; pages get error={null}.
/** Import flows: Signal JSON export, and Desktop DB + export merged as two sources. */
const expected = () => JSON.parse(fs.readFileSync(path.join(FIXTURE_EXPORT_DIR, 'expected.json'), 'utf8')) as { messages: number };
const count = (page: import('@playwright/test').Page, n: number) =>
  page.getByText(n.toLocaleString('en-US'), { exact: true }).or(page.getByText(String(n), { exact: true })).first();

test('imports a Signal JSON export (main.jsonl)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_EXPORT);
  await expect(page.getByText('Total Messages')).toBeVisible({ timeout: 30_000 });
  await expect(count(page, expected().messages)).toBeVisible();
  expect(errors).toEqual([]);
});

test('adds an export on top of a Desktop DB and merges the overlapping group', async ({ page }) => {
  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_DB);
  await expect(count(page, 3100)).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Data sources' }).click();
  await page.getByRole('dialog').locator('#db-upload').setInputFiles(FIXTURE_EXPORT);

  // Every exported message already exists in the DB, so the groups merge automatically.
  await expect(page.getByText(/Merged automatically/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(count(page, 3100)).toBeVisible();
  await expect(page.getByText('2 sources')).toBeVisible();

  await page.getByRole('link', { name: 'Group Chats' }).click();
  await page.getByLabel('Select Group Chat').click();
  await expect(page.getByRole('option')).toHaveCount(2);
});

test('explains encrypted databases instead of failing silently', async ({ page }) => {
  await page.goto('/');
  await page.locator('#db-upload').setInputFiles({ name: 'db.sqlite', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4096, 7) });
  await expect(page.getByText(/is encrypted/)).toBeVisible();
});
