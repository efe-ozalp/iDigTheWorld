import { expect, test } from '@playwright/test';
import { backToGlobe, dropAt, dropInTheMiddle, type Spot } from './globe';

/**
 * The whole game, once round. Only the staff's preview says where the sticker
 * is; the page is played exactly as a player would who had worked it out.
 */
const token = process.env.E2E_ADMIN_TOKEN ?? (process.env.E2E_BASE_URL ? '' : 'e2e-admin-token');

interface Preview {
  day: string;
  placeId: string;
  place: string;
  isOcean: boolean;
  at: Spot;
  digFrom: Spot;
  hints: { text: string }[];
  art: { url: string };
}

test.skip(!token, 'Needs E2E_ADMIN_TOKEN to know where the sticker is');
test.use({ contextOptions: { reducedMotion: 'reduce' }, viewport: { width: 1280, height: 800 } });

test('hints, a miss, the find, the peel, and the passport after a reload', async ({ page, request, baseURL }) => {
  test.setTimeout(180_000);
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));
  const own = new URL(baseURL!).hostname;
  await page.route((url) => url.hostname !== own, (route) => route.abort());

  // Everything the page loads is searched for the answer until it has been found.
  const loaded: Promise<string>[] = [];
  page.on('response', (response) => {
    if (/javascript|json|css|html|svg/.test(response.headers()['content-type'] ?? '')) {
      loaded.push(response.text().then((body) => `${response.url()}\n${JSON.stringify(response.headers())}\n${body}`, () => ''));
    }
  });

  await page.goto('/');
  // The first look at an empty development database hides a sticker in it.
  const tag = page.getByRole('button', { name: /Today’s sticker/ });
  await expect(tag).toContainText('left', { timeout: 20_000 });
  const today = new Date().toISOString().slice(0, 10);
  const preview = await request.get(`/api/admin/daily?day=${today}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(preview.status()).toBe(200);
  const secret = (await preview.json()) as Preview;

  // ---------- The hints, one at a time ----------
  await tag.click();
  const note = page.locator('#telegram');
  await expect(note).toContainText('midnight UTC');
  await expect(note.getByRole('button', { name: /Open the hint/ })).toHaveCount(1);
  await note.getByRole('button', { name: 'Open the hint: The region' }).click();
  await expect(note).toContainText(secret.hints[0].text);
  await note.getByRole('button', { name: 'Open the hint: The people and their past' }).click();
  await expect(note).toContainText(secret.hints[1].text);
  // The giveaway asks first, and "no" is what the keyboard lands on.
  await note.getByRole('button', { name: 'Open the hint: The giveaway' }).click();
  await expect(note.getByRole('button', { name: 'Keep it sealed' })).toBeFocused();
  await expect(note).not.toContainText(secret.hints[2].text);
  await note.getByRole('button', { name: 'Open it anyway' }).click();
  await expect(note).toContainText(secret.hints[2].text);
  await page.keyboard.press('Escape');
  await expect(note).toBeHidden();

  // ---------- A dig in the wrong place ----------
  const digAndSkip = async () => {
    await page.getByRole('button', { name: 'Dig!' }).click();
    await page.getByRole('button', { name: 'Skip' }).click({ timeout: 10_000 });
    await expect(page.getByText(/You surfaced (?:in|at)/)).toBeVisible({ timeout: 20_000 });
  };
  const middle = await dropInTheMiddle(page);
  await digAndSkip();
  await expect(page.getByText(/You surfaced [\d,]+ km from today’s sticker\./)).toBeVisible({ timeout: 15_000 });
  await backToGlobe(page);
  await tag.click();
  await expect(note).toContainText('Where you have looked today');
  await expect(note).toContainText('km away');
  await page.keyboard.press('Escape');

  // Until now, nothing that reached the browser may say where it is.
  const files = await Promise.all(loaded);
  expect(files.join('\n').length).toBeGreaterThan(100_000);
  // The app's own code is the same every day, so it can't tell. It names the sample digs, and the sticker may be hidden
  // at one of them; src/bundle.test.ts checks that it names no other place.
  const everything = files.filter((file) => !/^https?:\/\/[^/]+\/assets\//.test(file)).join('\n');
  expect(everything).toContain('/api/daily');
  expect(everything).toContain('/surface');
  const id = secret.placeId.replace(/^\w+:/, '');
  for (const word of [secret.art.url.split('/').pop()!.replace('.svg', ''), new RegExp(`\\b${id}\\b`), String(secret.at.lat), String(secret.at.lon), String(secret.digFrom.lon)]) {
    expect(everything).not.toMatch(word instanceof RegExp ? word : new RegExp(`(?<![\\d.])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`));
  }

  // ---------- The right place ----------
  await dropAt(page, middle, secret.digFrom);
  await digAndSkip();
  if (secret.isOcean) {
    const swim = page.getByRole('button', { name: 'Swim to nearest coast' });
    if (await swim.isVisible()) {
      await expect(page.getByText(/carried it ashore/)).toBeVisible({ timeout: 15_000 });
      await swim.click();
    }
  }
  const sticker = page.getByRole('button', { name: `Peel off today’s sticker, from ${secret.place}` });
  await expect(sticker).toBeVisible({ timeout: 20_000 });
  expect(await sticker.locator('img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
  await sticker.click();
  await expect(page.getByText(/Peeled! It is in your passport/)).toBeVisible({ timeout: 10_000 });
  await expect(sticker).toBeHidden();

  // ---------- And it stays ----------
  await page.reload();
  await expect(tag).toContainText('found', { timeout: 20_000 });
  await page.getByRole('button', { name: /Open your passport \(1 sticker\)/ }).click();
  const held = page.getByRole('dialog', { name: 'Your passport' }).getByRole('button', { name: new RegExp(`${secret.place} sticker`) });
  await expect(held).toBeVisible();
  await expect(held.locator('img')).toHaveAttribute('src', secret.art.url);
  expect(crashes).toEqual([]);
});
