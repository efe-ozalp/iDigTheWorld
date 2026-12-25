import { ai } from '../../../config/ai.js';
import { sticker } from '../../../config/sticker.js';
import { requireAdmin } from '../../../server/admin.js';
import type { GovernorStatus } from '../../../server/governor.js';
import { addDays, dayOf, privateJson } from '../../../server/http.js';
import type { Ctx } from '../../../server/modules.js';

/** What GET /api/admin/health answers. A part that could not be read is null, and the rest still shows. */
interface AdminHealth {
  version: string;
  environment: string;
  checkedAt: string;
  databases: Record<'content' | 'game', { ok: boolean; ms: number }>;
  /** Whether there is a sticker today, and how many of the coming days are ready. Never which place. */
  daily: { live: boolean; readyAhead: number } | null;
  /** What needs somebody's attention before players notice. Empty when all is well. */
  warnings: string[];
  /** The latest run of each scheduled job. */
  jobs: { name: string; ranAt: string; ok: boolean; ms: number }[] | null;
  wikimedia: GovernorStatus | null;
  /** Whether a model is set up. Asking it something would cost money, so this doesn't. */
  model: { provider: string; writes: string; keySet: boolean };
  /** AI spending today, in US dollars. */
  spending: { spent: number; reserved: number; cap: number } | null;
  /** The last seven days, newest first. */
  errors: { day: string; route: string; code: string; count: number }[] | null;
}

/** An answer, or null if the thing being asked is broken or slow. */
async function tryFor<T>(work: Promise<T>, ms = 3000): Promise<T | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(resolve, ms, null));
  return Promise.race([work, timeout]).catch(() => null);
}

async function ping(db: D1Database): Promise<{ ok: boolean; ms: number }> {
  const started = Date.now();
  const answer = await tryFor(db.prepare('SELECT 1 AS up').first());
  return { ok: answer !== null, ms: Date.now() - started };
}

async function daily(ctx: Ctx): Promise<AdminHealth['daily']> {
  const today = dayOf(ctx.now());
  const { results } = await ctx.env.GAME.prepare(
    "SELECT day FROM daily WHERE status = 'ready' AND day BETWEEN ?1 AND ?2",
  )
    .bind(today, addDays(today, 60))
    .all<{ day: string }>();
  const days = results.map((row) => row.day);
  return { live: days.includes(today), readyAhead: days.filter((day) => day > today).length };
}

function dailyWarnings(daily: AdminHealth['daily']): string[] {
  if (!daily) return ['The daily stickers could not be checked.'];
  const warnings = [];
  if (!daily.live) warnings.push('There is no sticker today.');
  if (daily.readyAhead < sticker.lowReserveDays) {
    warnings.push(`Stickers are ready for only ${daily.readyAhead} of the coming days. Below ${sticker.lowReserveDays} is too few.`);
  }
  return warnings;
}

async function jobs(ctx: Ctx): Promise<AdminHealth['jobs']> {
  const { results } = await ctx.env.CONTENT.prepare('SELECT name, ran_at, ok, ms FROM job_runs ORDER BY name').all<{
    name: string;
    ran_at: number;
    ok: number;
    ms: number;
  }>();
  return results.map((row) => ({ name: row.name, ranAt: new Date(row.ran_at).toISOString(), ok: row.ok === 1, ms: row.ms }));
}

async function spending(ctx: Ctx): Promise<AdminHealth['spending']> {
  const row = await ctx.env.CONTENT.prepare('SELECT spent_microusd, reserved_microusd FROM ai_spend WHERE day = ?1')
    .bind(dayOf(ctx.now()))
    .first<{ spent_microusd: number; reserved_microusd: number }>();
  const override = ctx.env.AI_DAILY_CAP_USD?.trim();
  return {
    spent: (row?.spent_microusd ?? 0) / 1e6,
    reserved: (row?.reserved_microusd ?? 0) / 1e6,
    cap: override ? Number(override) : ai.dailyCapUsd,
  };
}

async function errors(ctx: Ctx): Promise<AdminHealth['errors']> {
  const { results } = await ctx.env.CONTENT.prepare(
    'SELECT day, route, code, count FROM error_counts WHERE day > ?1 ORDER BY day DESC, count DESC LIMIT 100',
  )
    .bind(addDays(dayOf(ctx.now()), -7))
    .all<{ day: string; route: string; code: string; count: number }>();
  return results;
}

export async function adminHealth(request: Request, ctx: Ctx): Promise<Response> {
  await requireAdmin(request, ctx);
  const { env } = ctx;
  const [content, game, ...parts] = await Promise.all([
    ping(env.CONTENT),
    ping(env.GAME),
    tryFor(daily(ctx)),
    tryFor(jobs(ctx)),
    tryFor<GovernorStatus>(env.GOVERNOR.getByName('wikimedia').status()),
    tryFor(spending(ctx)),
    tryFor(errors(ctx)),
  ]);
  const report: AdminHealth = {
    version: env.VERSION ?? 'development',
    environment: env.ENVIRONMENT,
    checkedAt: ctx.now().toISOString(),
    databases: { content, game },
    daily: parts[0],
    warnings: dailyWarnings(parts[0]),
    jobs: parts[1],
    wikimedia: parts[2],
    model: {
      provider: env.AI_PROVIDER ?? 'none',
      writes: env.ANTHROPIC_MODEL ?? 'none',
      keySet: Boolean(env.ANTHROPIC_API_KEY?.trim()),
    },
    spending: parts[3],
    errors: parts[4],
  };
  return privateJson(report);
}
