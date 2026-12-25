import type { Ctx } from '../server/modules.js';
import type { Env } from './env.js';

type Job = (ctx: Ctx) => Promise<void>;

/**
 * What runs when, in UTC. The times must match "triggers" in wrangler.jsonc.
 * Each agent replaces its own entries; every job must be safe to run twice.
 */
export const JOBS: Record<string, { name: string; run: Job }> = {
  '0 12 * * *': { name: 'sticker: fill the reserve', run: async () => {} },
  '0 23 * * *': { name: 'sticker: check tomorrow', run: async () => {} },
  '20 0 * * *': { name: 'passport: clean up', run: async () => {} },
  '0 3 * * SUN': { name: 'data: refresh candidates', run: async () => {} },
};

export async function runScheduled(cron: string, at: Date, env: Env, exec: Pick<ExecutionContext, 'waitUntil'>): Promise<void> {
  const job = JOBS[cron];
  if (!job) {
    console.error(`[jobs] nothing is planned for "${cron}"`);
    return;
  }
  const ctx: Ctx = { env, params: {}, waitUntil: (work) => exec.waitUntil(work), now: () => at };
  try {
    await job.run(ctx);
    console.log(`[jobs] ${job.name}: done`);
  } catch (err) {
    // Never the message: a job that handles the daily sticker must not write its place to a log.
    console.error(`[jobs] ${job.name}: failed (${err instanceof Error ? err.name : 'error'})`);
    throw err;
  }
}
