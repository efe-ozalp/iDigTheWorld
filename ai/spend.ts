import { ai } from '../config/ai.js';
import { dayOf } from '../server/http.js';
import { log } from '../server/log.js';
import type { Ctx } from '../server/modules.js';
import { randomId } from '../server/secrets.js';
import { costMicrousd, worstCaseMicrousd } from './prices.js';
import { AiError, getProvider, type AiJob, type Completion, type CompletionRequest } from './provider.js';

/**
 * The daily spending cap. Every model call is paid for before it is made: its
 * worst case is reserved, and afterwards replaced by what it really used. A
 * call that cannot be reserved is not made.
 *
 * The cap is a promise about money, so a call whose cost is unknown counts at
 * its worst case. That is a call that timed out, lost its connection or got half
 * an answer, or one whose request died before it could settle: the model may
 * well have done the work. Only a call that the API refused with an error
 * status, or that was never sent, counts as nothing.
 */

/** The day's money is gone, or the part of it this caller may use. */
export class BudgetError extends Error {
  constructor() {
    super('The AI budget is used up.');
    this.name = 'BudgetError';
  }
}

/** Asks a model, inside whatever budget the caller was given. */
export type Ask = (job: AiJob, request: CompletionRequest) => Promise<Completion>;

/** How long after its own timeout a call is given up for dead. */
const GRACE_MS = 60_000;

/** The cap in millionths of a dollar. A setting that cannot be read counts as 0, so a typo never costs money. */
export function capMicrousd(ctx: Ctx): number {
  const setting = ctx.env.AI_DAILY_CAP_USD?.trim();
  if (!setting) return ai.dailyCapUsd * 1_000_000;
  const dollars = Number(setting);
  if (Number.isFinite(dollars) && dollars >= 0) return Math.floor(dollars * 1_000_000);
  log.error('config.unreadable', { setting: 'AI_DAILY_CAP_USD' });
  return 0;
}

/**
 * What each kind of caller may bring the day's total to, as a share of the cap.
 * Cards stop a little short of it, so a busy morning can never leave the world
 * without hints for the next sticker.
 */
export const SHARES = {
  hints: 1,
  cards: 1 - ai.hintReserveShare,
  ahead: ai.aheadShare,
} as const;

/** What is spent and reserved so far today. */
export async function committedMicrousd(ctx: Ctx): Promise<number> {
  const row = await ctx.env.CONTENT.prepare('SELECT reserved_microusd + spent_microusd AS total FROM ai_spend WHERE day = ?1')
    .bind(dayOf(ctx.now()))
    .first<{ total: number }>();
  return row?.total ?? 0;
}

/** Counts reservations nobody came back for as spent. */
const reclaim = (db: D1Database, now: number) => [
  db
    .prepare(
      `UPDATE ai_spend SET
         reserved_microusd = reserved_microusd - (SELECT SUM(microusd) FROM ai_reservations r WHERE r.day = ai_spend.day AND r.expires_at <= ?1),
         spent_microusd = spent_microusd + (SELECT SUM(microusd) FROM ai_reservations r WHERE r.day = ai_spend.day AND r.expires_at <= ?1)
       WHERE day IN (SELECT day FROM ai_reservations WHERE expires_at <= ?1)`,
    )
    .bind(now),
  db.prepare('DELETE FROM ai_reservations WHERE expires_at <= ?1').bind(now),
];

/** Sets money aside for one call. Null when that would pass the limit. */
export async function reserve(ctx: Ctx, microusd: number, share: number, lifetimeMs: number): Promise<string | null> {
  const db = ctx.env.CONTENT;
  const day = dayOf(ctx.now());
  const now = ctx.now().getTime();
  const id = randomId();
  const limit = Math.floor(capMicrousd(ctx) * share);
  // A batch is one transaction, so the row for the call exists exactly when its money is reserved.
  const results = await db.batch([
    db.prepare('INSERT INTO ai_spend (day) VALUES (?1) ON CONFLICT DO NOTHING').bind(day),
    ...reclaim(db, now),
    db
      .prepare(
        `INSERT INTO ai_reservations (reservation_id, day, microusd, expires_at)
         SELECT ?4, day, ?1, ?5 FROM ai_spend
          WHERE day = ?2 AND reserved_microusd + spent_microusd + ?1 <= ?3`,
      )
      .bind(microusd, day, limit, id, now + lifetimeMs),
    db
      .prepare(
        `UPDATE ai_spend
            SET reserved_microusd = reserved_microusd + ?1
          WHERE day = ?2 AND reserved_microusd + spent_microusd + ?1 <= ?3
         RETURNING day`,
      )
      .bind(microusd, day, limit),
  ]);
  return results.at(-1)!.results.length > 0 ? id : null;
}

/** Replaces a reservation with what the call really cost. Does nothing if it was already reclaimed. */
export async function settle(ctx: Ctx, id: string, microusd: number): Promise<void> {
  const db = ctx.env.CONTENT;
  await db.batch([
    db
      .prepare(
        `UPDATE ai_spend SET
           reserved_microusd = reserved_microusd - (SELECT microusd FROM ai_reservations WHERE reservation_id = ?1),
           spent_microusd = spent_microusd + ?2
         WHERE day = (SELECT day FROM ai_reservations WHERE reservation_id = ?1)`,
      )
      .bind(id, microusd),
    db.prepare('DELETE FROM ai_reservations WHERE reservation_id = ?1').bind(id),
  ]);
}

/** What a failed call is counted as having cost. */
function costOfFailure(err: unknown, model: string, reserved: number): number {
  if (!(err instanceof AiError)) return reserved;
  if (err.usage) return costMicrousd(model, err.usage);
  return err.free ? 0 : reserved;
}

/** The models, paid for from today's budget up to a share of the cap. */
export function paidModels(ctx: Ctx, share: number): Ask {
  return async (job, request) => {
    const provider = getProvider(ctx.env, job);
    const reserved = worstCaseMicrousd(provider.model, request);
    const id = await reserve(ctx, reserved, share, request.timeoutMs + GRACE_MS);
    if (!id) throw new BudgetError();
    let cost = reserved;
    try {
      const answer = await provider.ask(request);
      cost = costMicrousd(provider.model, answer.usage);
      return answer;
    } catch (err) {
      cost = costOfFailure(err, provider.model, reserved);
      throw err;
    } finally {
      // Not worth losing an answer over: an unsettled reservation is reclaimed at its worst case.
      await settle(ctx, id, cost).catch((error) => log.error('ai.settle_failed', { error }));
    }
  };
}
