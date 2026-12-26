import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

/** Two suites: the server's tests run inside the Workers runtime, the browser code's in Node. */
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                // Fixed values, so a developer's own .env.local can never change a result or be used up.
                AI_PROVIDER: 'anthropic',
                ANTHROPIC_API_KEY: '',
                ANTHROPIC_MODEL: 'claude-haiku-5-5',
                ANTHROPIC_CHECK_MODEL: 'claude-haiku-5-5',
                ANTHROPIC_HINT_MODEL: 'claude-sonnet-5-6',
                ANTHROPIC_BASE_URL: '',
                AI_DAILY_CAP_USD: '',
                COOKIE_SECRET: 'test-cookie-secret',
                NETWORK_SALT: 'test-network-salt',
                ADMIN_TOKEN: 'test-admin-token',
                TEST_CONTENT_MIGRATIONS: await readD1Migrations('migrations/content'),
                TEST_GAME_MIGRATIONS: await readD1Migrations('migrations/game'),
              },
              // Tests never reach the network. One that needs an outside answer supplies its own.
              outboundService: () => new Response('No network in tests', { status: 599 }) as never,
            },
          })),
        ],
        test: {
          name: 'server',
          include: ['{worker,server,ai,test}/**/*.test.ts'],
          setupFiles: ['./test/setup.ts'],
        },
      },
      { test: { name: 'browser', environment: 'node', include: ['{src,shared}/**/*.test.ts'] } },
    ],
  },
});
