import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURE_DB } from './global-setup';

/** Wrapped: build in the app, preview, publish as an encrypted link, open as a file. All same-origin. */
const BUILD_SNAPSHOTS = path.resolve('build', 'snapshots');

const ORIGIN = 'http://127.0.0.1:5056';
const offOrigin = (page: Page) => {
  const bad: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== ORIGIN) bad.push(r.url());
  });
  return bad;
};

async function openBuilder(page: Page) {
  await page.goto('/');
  await page.locator('#db-upload').setInputFiles(FIXTURE_DB);
  await expect(page.getByText('Total Messages')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Create Wrapped' }).first().click();
  const convs = page.getByLabel('Conversations');
  await convs.click();
  await page.getByRole('option').first().click();
  await page.keyboard.press('Escape');
  await page.getByLabel('Title', { exact: true }).fill('Test Wrapped 2026');
}

test('previews a Wrapped, publishes it as an encrypted link and opens it', async ({ page }) => {
  const bad = offOrigin(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openBuilder(page);

  // Signature words are opt-in and reviewable; removing one takes it out of the snapshot.
  await page.getByLabel(/Include the words each person uses/).check();
  await page.getByRole('button', { name: 'Review words' }).click();
  const chips = page.locator('.MuiChip-deletable', { hasText: /\(\d+\)$/ });
  await expect(chips.first()).toBeVisible({ timeout: 15_000 });
  const removed = (await chips.first().innerText()).replace(/ \(\d+\)$/, '');
  await chips.first().locator('.MuiChip-deleteIcon').click();
  await expect(page.getByText(`Removed: ${removed}`)).toBeVisible();

  // Awards can be renamed for this Wrapped.
  await page.getByLabel('Rename Chatterbox').fill('The Yapper');

  // Spirit units, animals and wisdom are assigned automatically and can be edited.
  await page.getByLabel(/Add spirit units/).check();
  await page.getByRole('button', { name: /Show assignments|Refresh/ }).click();
  const row = page.getByTestId('persona-row').first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  const viewer = (await row.locator('p').first().innerText()).trim();
  await row.getByLabel('Words of wisdom').fill('Never trust a ladder.');

  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByTestId('story')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Test Wrapped 2026').first()).toBeVisible();

  // After the group cards the story asks who's watching, then shows that person's own cards.
  const story = page.getByTestId('story');
  const forward = async (text: string) => {
    for (let k = 0; k < 60 && !(await story.getByText(text, { exact: true }).isVisible()); k++) await page.keyboard.press('ArrowRight');
    await expect(story.getByText(text, { exact: true })).toBeVisible();
  };
  // A quiz: tapping an answer reveals the right one and doesn't move the story on.
  await forward('Quiz time');
  await story.getByRole('button').first().click();
  await expect(story.getByTestId('quiz-reveal')).toBeVisible();
  await expect(story.getByText(/^(Correct!|Not quite\.)$/)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await forward('Who are you?');
  await story.getByRole('button', { name: viewer, exact: true }).click();
  await expect(story.getByText(`${viewer}'s year`)).toBeVisible();
  await forward('Your spirit unit');
  await expect(story.getByRole('img')).toBeVisible();
  const [unitPng] = await Promise.all([page.waitForEvent('download'), page.getByLabel('Save this card as an image').click()]);
  expect(unitPng.suggestedFilename()).toMatch(/-me-unit\.png$/);
  await forward('Your animal doppelgänger');
  await expect(story.getByText('“Never trust a ladder.”')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(story.getByText('“Never trust a ladder.”')).toBeVisible();
  // The last card leads on to the Explore and People tabs.
  await forward("That's a wrap");
  await story.getByRole('button', { name: "Explore the group's stats" }).click();
  const explore = page.getByTestId('explore-view');
  await expect(explore.getByText('At a glance')).toBeVisible();
  await expect(explore.getByText('😂 Funniest')).toBeVisible();
  // Tapping an award winner opens their page.
  await page.getByTestId('explore-awards').getByRole('button').first().click();
  await expect(page.getByTestId('person-view')).toBeVisible();
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(page.getByText('Signature words')).toBeVisible();
  await expect(page.getByText('Spirit unit, animal and wisdom')).toBeVisible();
  await expect(page.getByTestId('person-view').getByText(/The Yapper/)).toBeVisible();
  await expect(page.getByText(/\(of \d+\)/).first()).toBeVisible(); // ranking badges
  await expect(page.getByTestId('person-view').getByText(new RegExp(`^${removed} \\(`))).toHaveCount(0);
  await page.getByLabel('Close preview').click();

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Create encrypted link' }).click()]);
  const file = download.suggestedFilename();
  expect(file).toMatch(/^[A-Za-z0-9_-]{8,64}\.snap$/);
  fs.mkdirSync(BUILD_SNAPSHOTS, { recursive: true });
  const dest = path.join(BUILD_SNAPSHOTS, file);
  await download.saveAs(dest);
  const bytes = fs.readFileSync(dest);
  // Encrypted: none of the people's names or the title appear in the published file.
  expect(bytes.includes(Buffer.from('Test Wrapped'))).toBe(false);

  // Made on a local copy, so the link points at the published site; open it against the test server instead.
  const published = await page.locator('input[readonly]').inputValue();
  expect(published).toMatch(/^https:\/\/ahstewart\.github\.io\/signal-snapshot\/#\/w\//);
  const url = published.replace(/^https:\/\/[^#]+/, `${ORIGIN}/`);
  expect(url).toContain(`#/w/${file.replace('.snap', '')}/`);
  try {
    const fresh = await page.context().newPage();
    const bad2 = offOrigin(fresh);
    const engine: string[] = [];
    fresh.on('request', (r) => /analytics\.worker|\.wasm|staticSnapshot/.test(r.url()) && engine.push(r.url()));
    await fresh.goto(url);
    await expect(fresh.getByTestId('story')).toBeVisible({ timeout: 15_000 });
    await expect(fresh.getByText('Test Wrapped 2026').first()).toBeVisible();

    // Story cards save as 1080x1920 PNGs, rendered locally.
    await fresh.getByTestId('story').click({ position: { x: 300, y: 300 } });
    const [png] = await Promise.all([fresh.waitForEvent('download'), fresh.getByLabel('Save this card as an image').click()]);
    expect(png.suggestedFilename()).toMatch(/^test-wrapped-2026-messages\.png$/);
    const head = fs.readFileSync(await png.path());
    expect(head.subarray(1, 4).toString()).toBe('PNG');
    expect([head.readUInt32BE(16), head.readUInt32BE(20)]).toEqual([1080, 1920]);
    await fresh.screenshot({ path: test.info().outputPath('story.png') });

    // A wrong key fails cleanly.
    await fresh.goto(url.replace(/\/[^/]+$/, '/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'));
    await fresh.reload();
    await expect(fresh.getByRole('alert')).toBeVisible();
    // A link to a snapshot that isn't published says so.
    await fresh.goto(url.replace(/#\/w\/[^/]+\//, '#/w/doesnotexist123/'));
    await fresh.reload();
    await expect(fresh.getByText(/doesn't exist/)).toBeVisible();
    expect(bad2).toEqual([]);
    // Recipients only download the viewer: no analytics engine, no legacy snapshot data.
    expect(engine).toEqual([]);
  } finally {
    fs.rmSync(dest, { force: true });
  }
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
});

test('leaves an excluded person out of the Wrapped entirely', async ({ page }) => {
  await openBuilder(page);
  const row = page.getByTestId('person-row').nth(1);
  const name = (await row.locator('label').first().innerText()).trim();
  await row.getByRole('checkbox').uncheck();
  await expect(row.getByText(/^Left out/)).toBeVisible();
  // The award preview is recomputed without them.
  await expect(page.getByText(name, { exact: true })).toHaveCount(1); // just their struck-through row
  await page.getByRole('button', { name: 'Preview' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('story')).toBeVisible({ timeout: 30_000 });
  for (const tab of ['Story', 'Explore', 'People']) {
    await dialog.getByRole('tab', { name: tab }).click();
    await expect(dialog.getByText(name)).toHaveCount(0);
  }
});

test('loads summaries, spirit units and body parts from a settings file by name', async ({ page }) => {
  await openBuilder(page);
  const name = (await page.getByTestId('person-row').first().locator('label').first().innerText()).trim();
  // The shape `npm run personality` writes.
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: 'personality.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        blurbsByName: { [name]: 'Deadpan summary for the test.' },
        personasByName: {
          [name]: { unit: { name: 'A unit of static', emoji: '📻', blurb: 'Hums along.' }, bodyPart: { name: 'The ear', emoji: '👂', blurb: 'Listens to everything.' } },
          'Nobody Here': { bodyPart: { name: 'The elbow' } },
        },
      }),
    ),
  });
  await expect(page.getByText(/No one in the chosen chats is called Nobody Here/)).toBeVisible();
  await expect(page.getByLabel(/Add spirit units/)).toBeChecked();
  await page.getByRole('button', { name: /Show assignments|Refresh/ }).click();
  await expect(page.getByLabel(`Body part for ${name}`)).toHaveValue('The ear');

  await page.getByRole('button', { name: 'Preview' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('story')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('tab', { name: 'People' }).click();
  await dialog.getByLabel('Person').click();
  await page.getByRole('option', { name, exact: true }).click();
  const view = dialog.getByTestId('person-view');
  await expect(view.getByText('Deadpan summary for the test.')).toBeVisible();
  await expect(view.getByText('Spirit unit, body part, animal and wisdom')).toBeVisible();
  await expect(view.getByText('The ear')).toBeVisible();
  await expect(view.getByText('A unit of static')).toBeVisible();
});

test('opens a downloaded .snapshot file', async ({ page }) => {
  await openBuilder(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download .snapshot file' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.snapshot$/);
  const tmp = path.join(test.info().outputDir, download.suggestedFilename());
  await download.saveAs(tmp);

  await page.goto('/#/open');
  await page.locator('#snapshot-file').setInputFiles(tmp);
  await expect(page.getByTestId('story')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Test Wrapped 2026').first()).toBeVisible();

  await page.reload(); // a fresh viewer; the file picker is back
  await page.locator('#snapshot-file').setInputFiles({ name: 'bad.snapshot', mimeType: 'application/octet-stream', buffer: Buffer.from('nope') });
  await expect(page.getByRole('alert')).toBeVisible();
});

test('the legacy 2025 snapshot route still loads its data on demand', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/snapshot');
  await expect(page.getByText('Total Messages').first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
