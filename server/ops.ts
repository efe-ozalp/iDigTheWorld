import { dayOf } from './http.js';
import { log } from './log.js';
import type { Ctx } from './modules.js';

/**
 * What the server remembers about its own health: when each scheduled job last
 * ran, and how many errors each route gave each day. Read by /api/admin/health.
 * Nothing here says who asked, or for what. Writing it never gets in the way:
 * if the database is what broke, the log line is still there.
 */

export async function countError(route: string, code: string, ctx: Ctx): Promise<void> {
  await quietly(
    ctx.env.CONTENT.prepare(
      `INSERT INTO error_counts (day, route, code, count) VALUES (?1, ?2, ?3, 1)
       ON CONFLICT (day, route, code) DO UPDATE SET count = count + 1`,
    ).bind(dayOf(ctx.now()), route, code),
  );
}

export async function recordJob(name: string, ok: boolean, ms: number, ctx: Ctx): Promise<void> {
  await quietly(
    ctx.env.CONTENT.prepare(
      `INSERT INTO job_runs (name, ran_at, ok, ms) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (name) DO UPDATE SET ran_at = excluded.ran_at, ok = excluded.ok, ms = excluded.ms`,
    ).bind(name, Date.now(), ok ? 1 : 0, ms),
  );
}

async function quietly(statement: D1PreparedStatement): Promise<void> {
  try {
    await statement.run();
  } catch (error) {
    log.warn('ops.not_recorded', { error });
  }
}
