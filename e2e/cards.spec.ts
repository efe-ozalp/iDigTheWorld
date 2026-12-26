import { expect, test } from '@playwright/test';

test('a topic opens a card even when the server and every outside service are gone', async ({ page, baseURL }) => {
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));
  const own = new URL(baseURL!).hostname;
  await page.route((url) => url.hostname !== own || url.pathname.startsWith('/api/'), (route) => route.abort());

  await page.goto('/');
  await page.getByRole('button', { name: /Madison/ }).first().click();
  await expect(page.getByText('You are in')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /cuisine/i }).first().click();

  const card = page.getByRole('complementary', { name: 'Cuisine card' });
  await expect(card.getByText('From the encyclopedia')).toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole('link', { name: 'CC BY-SA 4.0' })).toBeVisible();
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toBeHidden();
  expect(crashes).toEqual([]);
});
