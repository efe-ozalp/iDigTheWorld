import { addDays, dayOf } from '../../../server/http.js';
import { log } from '../../../server/log.js';
import type { Ctx } from '../../../server/modules.js';

/** What is no longer needed, removed a little at a time so that nobody's dig has to wait for it. */

/**
 * How many rows go at once. D1 stops a query after 30 seconds and holds up
 * everybody else until then. A player takes along the rows of seven other
 * tables, so fewer of those: 500 with 40 stamps each, behind a million players
 * who are kept, took 0.2 seconds in SQLite on a laptop.
 */
const BATCH = 2000;
const PLAYER_BATCH = 500;
/** With the three kinds below this stays under the 1,000 queries one run may make. The rest waits for tomorrow. */
const MAX_BATCHES = 200;
const DIG_DAYS = 30;
const PLAYER_MONTHS = 13;

/** The same date some months earlier. */
function monthsBefore(at: Date, months: number): string {
  const then = new Date(at);
  then.setUTCMonth(then.getUTCMonth() - months);
  return dayOf(then);
}

async function inBatches(what: string, sql: string, value: string | number, ctx: Ctx, batch: number): Promise<void> {
  let count = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { meta } = await ctx.env.GAME.prepare(sql).bind(value, batch).run();
    // meta.changes also counts what went along with a player, so only a batch that removed nothing is the last.
    if (meta.changes === 0) break;
    count += meta.changes;
  }
  log.info(`cleanup.${what}`, { count });
}

export async function cleanUp(ctx: Ctx, batch = BATCH, playerBatch = Math.min(batch, PLAYER_BATCH)): Promise<void> {
  await inBatches(
    'digs',
    'DELETE FROM digs WHERE dig_id IN (SELECT dig_id FROM digs WHERE day < ?1 LIMIT ?2)',
    addDays(dayOf(ctx.now()), -DIG_DAYS),
    ctx,
    batch,
  );
  await inBatches(
    'counters',
    'DELETE FROM counters WHERE key IN (SELECT key FROM counters WHERE expires_at <= ?1 LIMIT ?2)',
    ctx.now().getTime(),
    ctx,
    batch,
  );
  // Chosen and deleted in one statement, so a sticker found in the same moment still saves its passport.
  await inBatches(
    'players',
    `DELETE FROM players WHERE player_id IN (
       SELECT player_id FROM players p
        WHERE seen_day < ?1
          AND NOT EXISTS (SELECT 1 FROM stickers s WHERE s.player_id = p.player_id)
          AND NOT EXISTS (SELECT 1 FROM passport_keys k WHERE k.player_id = p.player_id)
        LIMIT ?2)`,
    monthsBefore(ctx.now(), PLAYER_MONTHS),
    ctx,
    playerBatch,
  );
}
