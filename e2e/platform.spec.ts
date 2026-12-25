import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  const own = new URL(baseURL!).hostname;
  await page.route((url) => url.hostname !== own, (route) => route.abort());
});

test('still digs when the globe never arrives', async ({ page }) => {
  await page.route(/\/assets\/Globe3D/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('The 3D globe could not start')).toBeVisible();
  await page.getByRole('button', { name: /Madison/ }).first().click();
  await expect(page.getByText('You are in')).toBeVisible({ timeout: 15_000 });
});

test('goes to a spot that was picked before the globe arrived', async ({ page }) => {
  await page.route(/\/assets\/Globe3D/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByText('Unpacking the globe')).toBeVisible();
  await page.getByRole('button', { name: /Madison/ }).first().click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Madison', exact: true })).toBeVisible({ timeout: 15_000 });
});

test('breaks no content rule of its own', async ({ page }) => {
  const broken: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Permissions-Policy/.test(message.text())) broken.push(message.text());
  });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(broken).toEqual([]);
});

test('answers a file from an older release with a 404, and a page with the app', async ({ request }) => {
  const gone = await request.get('/assets/index-from-last-week.js');
  expect(gone.status()).toBe(404);
  expect(gone.headers()['cache-control']).toBe('private, no-store');
  const page = await request.get('/some/page');
  expect(page.status()).toBe(200);
  expect(page.headers()['cache-control']).toContain('must-revalidate');
  expect(page.headers()['content-security-policy']).toContain("default-src 'none'");
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('explains the antipode anyway', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'This tunnel needs JavaScript' })).toBeVisible();
    await expect(page.getByText('Still unpacking')).toBeHidden();
  });
});
