import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { TestEnv } from './helpers.js';

const bindings = env as unknown as TestEnv;
await applyD1Migrations(bindings.CONTENT, bindings.TEST_CONTENT_MIGRATIONS);
await applyD1Migrations(bindings.GAME, bindings.TEST_GAME_MIGRATIONS);
