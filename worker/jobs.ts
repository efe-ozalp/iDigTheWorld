import { log } from '../server/log.js';
import type { Ctx } from '../server/modules.js';
import { recordJob } from '../server/ops.js';
import type { Env } from './env.js';
import * as ai from './routes/ai.js';
import * as data from './routes/data.js';
import * as passport from './routes/passport.js';
import * as platform from './routes/platform.js';
import * as sticker from './routes/sticker.js';

/** Work that runs on a schedule. It must be safe to run twice. */
export interface Job {
  /** When, in UTC: one of the times under "triggers" in wrangler.jsonc. */
  cron: string;
  /** For the logs and the health page, for example "sticker: fill the reserve". */
  name: string;
  /** ctx.now() is the time the run was planned for, not the time it started. */
  run(ctx: Ctx): Promise<void>;
}

/**
 * Each area keeps its jobs beside its routes: worker/routes/<area>.ts may export
 *
 *   export const stickerJobs: Job[] = [{ cron: '0 12 * * *', name: 'sticker: fill the reserve', run: fillReserve }];
 *
 * and nothing here needs to change. Several areas may use the same time.
 */
const AREAS: Record<string, object> = { platform, data, ai, passport, sticker };

export const JOBS: readonly Job[] = Object.entries(AREAS).flatMap(
  ([area, module]) => (module as Record<string, Job[] | undefined>)[`${area}Jobs`] ?? [],
);

/** Runs everything planned for a time. One job failing does not stop the next. */
export async function runScheduled(
  cron: string,
  at: Date,
  env: Env,
  exec: Pick<ExecutionContext, 'waitUntil'>,
  jobs: readonly Job[] = JOBS,
): Promise<void> {
  const due = jobs.filter((job) => job.cron === cron);
  if (due.length === 0) log.warn('job.none_planned');

  const ctx: Ctx = { env, params: {}, waitUntil: (work) => exec.waitUntil(work), now: () => new Date(at) };
  const failed: string[] = [];
  for (const job of due) {
    const started = Date.now();
    try {
      await job.run(ctx);
      log.info('job.done', { job: job.name, ms: Date.now() - started });
    } catch (error) {
      // Never the message: a job that handles the daily sticker must not write its place to a log.
      log.error('job.failed', { job: job.name, ms: Date.now() - started, error });
      failed.push(job.name);
    }
    await recordJob(job.name, !failed.includes(job.name), Date.now() - started, ctx);
  }
  // Marks the run as failed in Cloudflare's own list of scheduled runs.
  if (failed.length > 0) throw new Error(`Failed: ${failed.join(', ')}`);
}
