import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { TestEnv } from './helpers.js';
import { loadWorld } from './world.js';

const bindings = env as unknown as TestEnv;
await applyD1Migrations(bindings.CONTENT, bindings.TEST_CONTENT_MIGRATIONS);
await applyD1Migrations(bindings.GAME, bindings.TEST_GAME_MIGRATIONS);
// Every test asks about the real world: the outlines, and a sample of its towns.
await loadWorld(bindings.CONTENT);
