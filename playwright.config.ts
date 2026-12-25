import { defineConfig, devices } from '@playwright/test';

/**
 * The whole loop in a real browser, against the built Worker running locally.
 * Set E2E_BASE_URL to test a deployed preview instead.
 */
const deployed = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? 4310);

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: deployed ?? `http://localhost:${port}`,
    ...devices['Desktop Chrome'],
    // The globe needs WebGL, which headless Chromium draws in software.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    screenshot: 'only-on-failure',
  },
  webServer: deployed
    ? undefined
    : {
        command: `npm run db:local && npm run build && npx vite preview --port ${port} --strictPort`,
        // Not /api/health: that also needs a live daily sticker, and a fresh database has none.
        url: `http://localhost:${port}/`,
        timeout: 120_000,
        // The daily sticker's test asks the staff preview where to dig. A made-up token, for this local server only.
        env: { ADMIN_TOKEN: 'e2e-admin-token', CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true' },
        reuseExistingServer: !process.env.CI,
      },
});
