import { publicJson, privateJson, addDays, dayOf } from '../../server/http.js';
import type { Route } from '../../server/modules.js';
import type { HealthResponse } from '../../shared/contracts.js';
import type { Job } from '../jobs.js';
import { adminHealth } from './platform/health.js';

/** Days of error counts to keep. */
const KEEP_DAYS = 30;

/** Owner: platform. */
export const platformRoutes: Route[] = [
  {
    // For the uptime check, so it is cheap: one small question to the database, no outside calls.
    method: 'GET',
    path: '/api/health',
    async handler(_request, ctx) {
      const version = ctx.env.VERSION ?? 'development';
      let live = false;
      try {
        // Only whether there is one. Nothing about where may leave that table.
        const row = await ctx.env.GAME.prepare("SELECT 1 FROM daily WHERE day = ?1 AND status = 'ready'")
          .bind(dayOf(ctx.now()))
          .first();
        live = row !== null;
      } catch {
        // The database did not answer: not healthy.
      }
      return live
        ? publicJson({ ok: true, version } satisfies HealthResponse, 10)
        : privateJson({ ok: false, version } satisfies HealthResponse, { status: 503 });
    },
  },
  { method: 'GET', path: '/api/admin/health', handler: adminHealth },
];

export const platformJobs: Job[] = [
  {
    cron: '20 0 * * *',
    name: 'platform: forget old error counts',
    async run(ctx) {
      await ctx.env.CONTENT.prepare('DELETE FROM error_counts WHERE day < ?1')
        .bind(addDays(dayOf(ctx.now()), -KEEP_DAYS))
        .run();
    },
  },
];
