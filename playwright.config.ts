import { defineConfig, devices } from '@playwright/test';

/**
 * The whole loop in a real browser, against the built Worker running locally.
 * Set E2E_BASE_URL to test a deployed preview instead.
 */
const deployed = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? 4310);

/**
 * The daily sticker's test asks the staff preview where to dig, with a made-up
 * token that only the local build is given. It is added to the build's own
 * settings, because passing the shell's environment on would write all of it,
 * real secrets included, into dist/.
 */
const staffToken = `printf '\\nADMIN_TOKEN=e2e-admin-token\\n' >> dist/idigtheworld_dev/.dev.vars`;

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
        command: `npm run db:local && npm run build && ${staffToken} && npx vite preview --port ${port} --strictPort`,
        // Not /api/health: that also needs a live daily sticker, and a fresh database has none.
        url: `http://localhost:${port}/`,
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      },
});
