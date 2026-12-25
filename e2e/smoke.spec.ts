import { expect, test, type Page } from '@playwright/test';

/** Every service outside our own site is unreachable: the app must still work. */
async function cutOffTheWorld(page: Page, baseURL: string) {
  const own = new URL(baseURL).hostname;
  await page.route((url) => url.hostname !== own, (route) => route.abort());
}

test('digs from Madison to the Indian Ocean with no outside network', async ({ page, baseURL }) => {
  const crashes: string[] = [];
  page.on('pageerror', (error) => crashes.push(error.message));
  await cutOffTheWorld(page, baseURL!);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /DigTheWorld/ })).toBeVisible();
  await page.getByRole('button', { name: /Madison/ }).first().click();

  await expect(page.getByText('You are in')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Madison', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dig!' }).click();

  await page.getByRole('button', { name: 'Skip' }).click({ timeout: 10_000 });
  await expect(page.getByText('You surfaced in')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Indian Ocean', exact: true })).toBeVisible();
  expect(crashes).toEqual([]);
});
